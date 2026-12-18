import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { checkOffice, clearOfficeCache, EXCEL_LIMITS, OFFICE_LIMITS, PDF_LIMITS } from '../src/services/office-check';
import { htmlUrl, KnowledgeService } from '../src/services/knowledge.service';
import { HTML_VIEW_CSP } from '../src/routes/knowledge.routes';
import { formatByName } from '../src/services/text-format';
import { login, setup, single, type TestCtx, tmpDir, write } from './helpers';

async function zip(files: Record<string, string | Buffer>): Promise<Buffer> {
  const z = new JSZip();
  for (const [name, data] of Object.entries(files)) z.file(name, data);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

describe('XML・HTML の判定', () => {
  it('既定と規則', () => {
    expect(formatByName('a.xml', 'a.xml', [], true)).toEqual({ kind: 'text', format: 'xml' });
    expect(formatByName('a.HTML', 'a.HTML', [], true)).toEqual({ kind: 'html' });
    expect(formatByName('a.htm', 'a.htm', [], true)).toEqual({ kind: 'html' });
    expect(formatByName('a.xhtml', 'a.xhtml', [{ type: 'ext', value: '.xhtml', format: 'html' }], true)).toEqual({ kind: 'html' });
  });

  it('htmlUrl はパスの各部分をエンコードする', () => {
    expect(htmlUrl('knowledge', 'default/a b/手順#1.html')).toBe(`/api/knowledge/html/knowledge/default/a%20b/${encodeURIComponent('手順#1.html')}`);
  });
});

describe('checkOffice', () => {
  let dir: string;
  beforeEach(() => {
    dir = tmpDir();
    clearOfficeCache();
  });

  it('正常な Word・PowerPoint は ok、必須パーツが無い・壊れた ZIP・旧形式は理由付きで ng', async () => {
    const docx = write(dir, 'a.docx', await zip({ 'word/document.xml': '<w:document/>' }));
    const pptx = write(dir, 'a.pptx', await zip({ 'ppt/presentation.xml': '<p:presentation/>' }));
    expect(await checkOffice(docx)).toEqual({ ok: true });
    expect(await checkOffice(pptx)).toEqual({ ok: true });
    const wrong = write(dir, 'b.docx', await zip({ 'ppt/presentation.xml': 'x' }));
    expect(await checkOffice(wrong)).toEqual({ ok: false, reason: expect.stringContaining('壊れている') });
    const broken = write(dir, 'c.pptx', 'not a zip');
    expect(await checkOffice(broken)).toEqual({ ok: false, reason: expect.stringContaining('壊れている') });
    const old = write(dir, 'd.doc', 'x');
    expect(await checkOffice(old)).toEqual({ ok: false, reason: expect.stringContaining('旧形式') });
  });

  it('上限(サイズ・エントリ数・展開後のサイズ)', async () => {
    const big = write(dir, 'big.docx', 'x');
    fs.truncateSync(big, OFFICE_LIMITS.maxBytes + 1);
    expect((await checkOffice(big)).reason).toContain('大きすぎ');
    const many: Record<string, string> = { 'word/document.xml': 'x' };
    for (let i = 0; i < OFFICE_LIMITS.maxEntries; i++) many[`f/${i}`] = '';
    expect((await checkOffice(write(dir, 'many.docx', await zip(many)))).reason).toContain('大きすぎ');
    const bomb = await zip({ 'word/document.xml': 'x', 'big.bin': Buffer.alloc(OFFICE_LIMITS.maxUncompressedBytes + 1) });
    expect((await checkOffice(write(dir, 'bomb.docx', bomb))).reason).toContain('大きすぎ');
  });

  it('PDF: 先頭 1,024 バイトに %PDF- があれば表示できる。ないもの・大きすぎるものは理由を返す', async () => {
    expect(await checkOffice(write(dir, 'ok.pdf', '%PDF-1.7\n...'))).toEqual({ ok: true });
    expect(await checkOffice(write(dir, 'bom.pdf', `${'x'.repeat(1000)}%PDF-1.4`))).toEqual({ ok: true });
    expect((await checkOffice(write(dir, 'late.pdf', `${'x'.repeat(1030)}%PDF-1.4`))).ok).toBe(false);
    expect((await checkOffice(write(dir, 'text.pdf', 'ただのテキスト'))).ok).toBe(false);
    expect((await checkOffice(write(dir, 'empty.pdf', ''))).ok).toBe(false);
    const big = write(dir, 'big.pdf', '%PDF-1.7');
    fs.truncateSync(big, PDF_LIMITS.maxBytes + 1);
    expect(await checkOffice(big)).toEqual({ ok: false, reason: 'ファイルが大きすぎて表示できません' });
    // 形式は画面に出る名前の拡張子で決める(リンクの名前が .pdf なら PDF として確かめる)
    expect(await checkOffice(write(dir, 'blob', '%PDF-1.7'), 'manual.pdf')).toEqual({ ok: true });
  });

  it('同じファイルは結果をキャッシュし、更新されたら確認し直す。件数の上限を超えると古いものを捨てる', async () => {
    const f = write(dir, 'a.docx', 'broken');
    expect((await checkOffice(f)).ok).toBe(false);
    const spy = jest.spyOn(JSZip, 'loadAsync');
    expect((await checkOffice(f)).ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    fs.writeFileSync(f, await zip({ 'word/document.xml': 'x' }));
    fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
    expect((await checkOffice(f)).ok).toBe(true);
    for (let i = 0; i < 51; i++) await checkOffice(write(dir, `n${i}.docx`, 'x'));
    spy.mockClear();
    await checkOffice(f);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('KnowledgeService の HTML・Word・PowerPoint', () => {
  let k: KnowledgeService;
  let kd: string;
  beforeAll(async () => {
    clearOfficeCache();
    const base = tmpDir();
    kd = path.join(base, 'k');
    write(kd, 'web/index.html', '<p>本文</p>');
    write(kd, 'web/page.xhtml', '<p>x</p>');
    write(kd, 'web/s.css', 'p{}');
    write(kd, 'web/font.woff2', 'x');
    write(kd, 'web/x.unknown', 'x');
    write(kd, 'web/big.htm', 'x');
    fs.truncateSync(path.join(kd, 'web/big.htm'), 2 * 1024 * 1024 + 1);
    write(kd, 'data/a.xml', '<a/>');
    write(kd, 'doc/a.docx', await zip({ 'word/document.xml': 'x' }));
    write(kd, 'doc/b.pptx', 'broken');
    write(kd, 'doc/c.ppt', 'x');
    write(kd, 'doc/d.pdf', '%PDF-1.7');
    write(kd, 'doc/e.pdf', 'broken');
    k = new KnowledgeService(single(kd), 0, () => [
      { type: 'ext', value: '.xhtml', format: 'html' },
      { type: 'ext', value: '.docx', format: 'plain' },
    ]);
  });

  it('一覧と表示用データ', async () => {
    expect(k.list('default/doc').map((e) => [e.name, e.kind])).toEqual([
      ['a.docx', 'word'],
      ['b.pptx', 'powerpoint'],
      ['c.ppt', 'powerpoint'],
      ['d.pdf', 'pdf'],
      ['e.pdf', 'pdf'],
    ]);
    expect(await k.read('knowledge', 'default/data/a.xml')).toMatchObject({ kind: 'text', format: 'xml' });
    expect(await k.read('knowledge', 'default/web/index.html')).toMatchObject({
      kind: 'html',
      content: '<p>本文</p>',
      htmlUrl: '/api/knowledge/html/knowledge/default/web/index.html',
    });
    const big = await k.read('knowledge', 'default/web/big.htm');
    expect(big.content).toBeUndefined();
    expect(big.htmlUrl).toBe('/api/knowledge/html/knowledge/default/web/big.htm');
    expect((await k.read('knowledge', 'default/web/page.xhtml')).kind).toBe('html');
    expect(await k.read('knowledge', 'default/doc/a.docx')).toMatchObject({ kind: 'word', preview: { ok: true } });
    expect((await k.read('knowledge', 'default/doc/b.pptx')).preview?.ok).toBe(false);
    expect((await k.read('knowledge', 'default/doc/c.ppt')).preview?.ok).toBe(false);
    expect(await k.read('knowledge', 'default/doc/d.pdf')).toMatchObject({
      kind: 'pdf',
      preview: { ok: true },
      rawUrl: '/api/knowledge/raw?root=knowledge&path=default%2Fdoc%2Fd.pdf',
    });
    expect((await k.read('knowledge', 'default/doc/e.pdf')).preview?.ok).toBe(false);
  });

  it('htmlAsset の Content-Type', () => {
    expect(k.htmlAsset('knowledge', 'default/web/index.html').mime).toBe('text/html; charset=utf-8');
    expect(k.htmlAsset('knowledge', 'default/web/page.xhtml').mime).toBe('text/html; charset=utf-8');
    expect(k.htmlAsset('knowledge', 'default/web/s.css').mime).toBe('text/css; charset=utf-8');
    expect(k.htmlAsset('knowledge', 'default/web/font.woff2').mime).toBe('font/woff2');
    expect(k.htmlAsset('knowledge', 'default/web/x.unknown').mime).toBe('application/octet-stream');
  });

  it('種類と表示できるかは、画面に出る名前(リンクならリンクの名前)の拡張子で決める', async () => {
    write(kd, 'blobs/7f3a', await zip({ 'word/document.xml': 'x' }));
    fs.symlinkSync(path.join(kd, 'blobs/7f3a'), path.join(kd, 'manual.docx'));
    expect(await k.read('knowledge', 'default/manual.docx')).toMatchObject({ kind: 'word', preview: { ok: true } });
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('S').getCell('A1').value = 'v';
    await wb.xlsx.writeFile(path.join(kd, 'blobs/book.bak'));
    fs.symlinkSync(path.join(kd, 'blobs/book.bak'), path.join(kd, 'book.xlsx'));
    const book = await k.read('knowledge', 'default/book.xlsx');
    expect(book.kind).toBe('excel');
    expect(book.sheets?.[0].name).toBe('S');
    await expect(k.readExcelImage('knowledge', 'default/book.xlsx', 0, 0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // 拡張子は .xlsx でも中身が読めないものは、エラーにせず表示できない旨を返す
    write(kd, 'broken.xlsx', 'not a zip');
    expect(await k.read('knowledge', 'default/broken.xlsx')).toMatchObject({
      kind: 'excel',
      preview: { ok: false, reason: expect.stringContaining('壊れて') },
    });
  });

  it('Excel は解析の前にサイズ・展開後のサイズ・必須パーツを確かめ、超えたら解析しない', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('S').getCell('A1').value = 'v';
    fs.mkdirSync(path.join(kd, 'size'), { recursive: true });
    await wb.xlsx.writeFile(path.join(kd, 'size/ok.xlsx'));
    const saved = { ...EXCEL_LIMITS };
    try {
      EXCEL_LIMITS.maxBytes = 10;
      clearOfficeCache();
      expect(await k.read('knowledge', 'default/size/ok.xlsx')).toMatchObject({
        kind: 'excel',
        preview: { ok: false, reason: expect.stringContaining('大きすぎ') },
      });
      await expect(k.readExcelImage('knowledge', 'default/size/ok.xlsx', 0, 0)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      Object.assign(EXCEL_LIMITS, saved, { maxUncompressedBytes: 10 });
      clearOfficeCache();
      expect((await k.read('knowledge', 'default/size/ok.xlsx')).preview?.reason).toContain('大きすぎ');
    } finally {
      Object.assign(EXCEL_LIMITS, saved);
      clearOfficeCache();
    }
    // Word・PowerPoint の上限は Excel の上限と別
    expect(OFFICE_LIMITS.maxBytes).toBeGreaterThan(EXCEL_LIMITS.maxBytes);
    // 必須パーツ(xl/workbook.xml)が無い ZIP は解析しない。あっても解析できなければ壊れている旨
    write(kd, 'size/nowb.xlsx', await zip({ 'a.xml': 'x' }));
    expect((await k.read('knowledge', 'default/size/nowb.xlsx')).preview?.reason).toContain('壊れて');
    write(kd, 'size/badwb.xlsx', await zip({ 'xl/workbook.xml': 'not xml <' }));
    expect(await k.read('knowledge', 'default/size/badwb.xlsx')).toMatchObject({ preview: { ok: false, reason: expect.stringContaining('壊れて') } });
    expect((await k.read('knowledge', 'default/size/ok.xlsx')).sheets?.[0].name).toBe('S');
  });

  it('リンクのファイルは、リンクそのものの名前で種類・名前を決める(検索と同じ)', async () => {
    write(kd, 'docs/guide.txt', '# 見出し');
    fs.symlinkSync(path.join(kd, 'docs/guide.txt'), path.join(kd, 'guide.md'));
    expect(k.list('default').find((e) => e.name === 'guide.md')).toMatchObject({ path: 'default/guide.md', kind: 'markdown' });
    expect(await k.read('knowledge', 'default/guide.md')).toMatchObject({ name: 'guide.md', kind: 'markdown', content: '# 見出し' });
    expect(await k.read('knowledge', 'default/docs/guide.txt')).toMatchObject({ name: 'guide.txt', kind: 'text' });
  });

  it('ディレクトリ規則は要求されたパス(ツリーと同じ論理パス)で判定する', async () => {
    write(kd, 'site/p.page', '<p>x</p>');
    fs.symlinkSync(path.join(kd, 'site'), path.join(kd, 'alias'));
    const ks = new KnowledgeService(single(kd), 0, () => [{ type: 'dir', value: 'default/site', format: 'html' }]);
    expect(ks.list('default/alias').map((e) => [e.path, e.kind])).toEqual([['default/alias/p.page', 'text']]);
    expect(ks.list('default/site').map((e) => e.kind)).toEqual(['html']);
    // リンク経由はツリーと同じ判定・同じパス
    expect(await ks.read('knowledge', 'default/alias//p.page')).toMatchObject({ kind: 'text', path: 'default/alias/p.page' });
    expect(await ks.read('knowledge', 'default/site\\p.page')).toMatchObject({ kind: 'html', path: 'default/site/p.page' });
    expect(ks.htmlAsset('knowledge', 'default/alias/p.page').mime).not.toContain('text/html');
    expect(ks.htmlAsset('knowledge', 'default/site/p.page').mime).toBe('text/html; charset=utf-8');
  });
});

describe('HTML の表示用配信口', () => {
  let t: TestCtx;
  let a: Awaited<ReturnType<typeof login>>;
  beforeAll(async () => {
    t = await setup();
    a = await login(t.app);
    const kd = t.c.env.knowledgeBases[0].dir;
    write(kd, 'web/doc/page.html', '<link rel="stylesheet" href="../css/s.css"><img src="../img/a.png"><script>x()</script>');
    write(kd, 'web/css/s.css', 'p{color:red}');
    write(kd, 'web/img/a.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it('HTML と相対パスの資源を、隔離のヘッダ付きで返す', async () => {
    const r = await a.agent.get('/api/knowledge/html/knowledge/default/web/doc/page.html');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(r.headers['content-security-policy']).toBe(HTML_VIEW_CSP);
    expect(HTML_VIEW_CSP).toMatch(/^sandbox allow-same-origin; default-src 'none';/);
    expect(r.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('private, no-cache');
    expect(r.text).toContain('<script>');
    const css = await a.agent.get('/api/knowledge/html/knowledge/default/web/css/s.css');
    expect(css.headers['content-type']).toBe('text/css; charset=utf-8');
    expect(css.headers['content-security-policy']).toBe(HTML_VIEW_CSP);
    const img = await a.agent.get('/api/knowledge/html/knowledge/default/web/img/a.png');
    expect(img.headers['content-type']).toBe('image/png');
    const jp = await a.agent.get(`/api/knowledge/html/knowledge/default/sys/${encodeURIComponent('手順.md')}`);
    expect(jp.status).toBe(200);
    expect(jp.headers['content-type']).toBe('application/octet-stream');
  });

  it('未ログイン・不正なルート・ルート外・隠しファイル・存在しないパスは拒否する', async () => {
    const { default: request } = await import('supertest');
    expect((await request(t.app).get('/api/knowledge/html/knowledge/default/web/doc/page.html')).status).toBe(401);
    expect((await a.agent.get('/api/knowledge/html/etc/passwd')).status).toBe(400);
    expect((await a.agent.get('/api/knowledge/html/knowledge/default/%2e%2e/package.json')).status).toBe(400);
    expect((await a.agent.get('/api/knowledge/html/knowledge/default/.secret/s.md')).status).toBe(400);
    expect((await a.agent.get('/api/knowledge/html/knowledge/default/web/none.html')).status).toBe(404);
    expect((await a.agent.get('/api/knowledge/html/knowledge/default/web')).status).toBe(400);
  });

  it('画面の CSP は frame-src を自分自身に限る', async () => {
    const r = await a.agent.get('/api/health');
    expect(r.headers['content-security-policy']).toContain("frame-src 'self'");
  });

  it('画面の CSP は upgrade-insecure-requests を付けない(http で公開しても CSS・JS を https で取りに行かない)', async () => {
    const r = await a.agent.get('/api/health');
    expect(r.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(r.headers['strict-transport-security']).toBeUndefined();
  });
});
