import path from 'node:path';
import fs from 'node:fs';
import { CitationService } from '../src/services/citation.service';
import { KnowledgeService } from '../src/services/knowledge.service';
import { makeKnowledge, tmpDir } from './helpers';

describe('CitationService', () => {
  let svc: CitationService;
  let kdir: string;
  beforeAll(async () => {
    const base = tmpDir();
    const d = await makeKnowledge(base);
    kdir = d.knowledgeDir;
    svc = new CitationService(new KnowledgeService(d.knowledgeDir, d.originalsDir), [d.knowledgeDir, fs.realpathSync(d.knowledgeDir) + '/']);
  });

  it('knowledge:// 形式を検出し、原本付きの根拠一覧を作る', () => {
    const r = svc.linkify('根拠: knowledge://sys/手順.md。');
    expect(r.content).toBe(`根拠: [手順.md](knowledge://${encodeURI('sys/手順.md')})。`);
    expect(r.citations).toEqual([{ path: 'sys/手順.md', original: 'sys/手順書.xlsx', originalSheet: '2' }]);
  });

  it('絶対パス・knowledge/ 相対・バッククォート囲みも変換し、重複は 1 件', () => {
    const text = `参照: ${path.join(kdir, 'sys/障害.md')} と \`knowledge/sys/障害.md\` と ./knowledge/note.txt`;
    const r = svc.linkify(text);
    expect(r.content).toContain(`[障害.md](knowledge://${encodeURI('sys/障害.md')})`);
    expect(r.content).not.toContain('`');
    expect(r.content).toContain('[note.txt](knowledge://note.txt)');
    expect(r.citations).toEqual([{ path: 'sys/障害.md', original: 'deep/障害.xlsx' }, { path: 'note.txt' }]);
  });

  it('Markdown リンク/画像のターゲットを正規化、存在しない根拠はリンク解除', () => {
    const r = svc.linkify(
      '[手順](knowledge/sys/手順.md#sec) ![図](knowledge://sys/img.png) [無い](knowledge://none.md) ![無い画像](knowledge://none.png) [外部](https://example.com)',
    );
    expect(r.content).toBe(
      `[手順](knowledge://${encodeURI('sys/手順.md')}) ![図](/api/knowledge/raw?root=knowledge&path=${encodeURIComponent('sys/img.png')}) 無い ![無い画像](knowledge://none.png) [外部](https://example.com)`,
    );
  });

  it('ルート外・存在しないパスはリンク化しない / URL エンコード済みも解決', () => {
    expect(svc.linkify('knowledge://../outside/leak.md と knowledge://nope.md').content).toBe('knowledge://../outside/leak.md と knowledge://nope.md');
    expect(svc.linkify('knowledge://%E3%81%82%').citations).toEqual([]);
    expect(svc.linkify(`knowledge://${encodeURI('sys/手順.md')}`).citations).toHaveLength(1);
  });

  it('コードブロック内は変更しない', () => {
    const t = '```\nknowledge://sys/手順.md\n```';
    expect(svc.linkify(t)).toEqual({ content: t, citations: [] });
  });

  it('outputs/ 参照をダウンロードリンクに置換する', () => {
    const outputs = new Map([['result.csv', '/api/files/1/content']]);
    const r = svc.linkify('作成: outputs/result.csv と [DL](outputs/result.csv) と ![](./outputs/result.csv) と `/tmp/run/outputs/result.csv`', outputs);
    expect(r.content).toBe('作成: [result.csv](/api/files/1/content) と [DL](/api/files/1/content) と ![](/api/files/1/content) と [result.csv](/api/files/1/content)');
  });
});
