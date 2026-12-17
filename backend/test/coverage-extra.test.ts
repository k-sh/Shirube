import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from '../src/config/env';
import { createContainer } from '../src/container';
import { openDatabase } from '../src/db/database';
import { AuditRepository } from '../src/repositories/audit.repository';
import { AgentWorkspace } from '../src/services/agent/agent-workspace';
import { CitationService } from '../src/services/citation.service';
import { KnowledgeService } from '../src/services/knowledge.service';
import { login, makeEnv, parseSse, setup, single, tmpDir, write, writeXlsx } from './helpers';

describe('分岐の補完', () => {
  it('DATA_DIR 未指定時は ./data', () => {
    const base = tmpDir();
    expect(loadEnv({ JWT_SECRET: 'x', KNOWLEDGE_DIR1: 'k', KNOWLEDGE_NAME1: 'k' }, base).dataDir).toBe(path.join(base, 'data'));
  });

  it('引数省略時は process.env / process.cwd() を使う', () => {
    const prev = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'from-process';
    process.env.KNOWLEDGE_DIR1 = process.cwd();
    process.env.KNOWLEDGE_NAME1 = 'k';
    try {
      expect(loadEnv().jwtSecret).toBe('from-process');
    } finally {
      delete process.env.KNOWLEDGE_DIR1;
      delete process.env.KNOWLEDGE_NAME1;
      if (prev === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prev;
    }
  });

  it('mock 不許可・ナレッジ不在でもコンテナを作れる', () => {
    const base = tmpDir();
    const c = createContainer(makeEnv(base, { allowMockAgent: false, knowledgeDir: path.join(base, 'none') }));
    expect(c.settings.get().agent.runner).toBe('mock');
  });

  it('監査ログの detail は文字列もそのまま保存', () => {
    const repo = new AuditRepository(openDatabase(':memory:'));
    repo.log(null, 'x', 'plain');
    repo.log(null, 'y');
    expect(repo.list(2).map((l) => l.detail)).toEqual([null, 'plain']);
  });

  it('ナレッジ一覧は通常ファイル・ディレクトリ以外(FIFO)を除外', () => {
    const d = tmpDir();
    write(d, 'k/a.md', '#');
    execSync(`mkfifo ${JSON.stringify(path.join(d, 'k', 'pipe'))}`);
    expect(new KnowledgeService(single(path.join(d, 'k'))).list('default').map((e) => e.name)).toEqual(['a.md']);
  });

  it('原本候補がディレクトリなら次の拡張子を試す', async () => {
    const d = tmpDir();
    write(d, 'k/e/dir.md', '#');
    fs.mkdirSync(path.join(d, 'o/e/dir.xlsx'), { recursive: true });
    await writeXlsx(path.join(d, 'o/e/dir.xlsm'), [['x']]);
    expect(new KnowledgeService(single(path.join(d, 'k'), path.join(d, 'o'))).findOriginal('default/e/dir.md')).toBe('default/e/dir.xlsm');
  });

  it('スキル内のシンボリックリンクは一覧に含めない', () => {
    const d = tmpDir();
    const ws = new AgentWorkspace(d, single(d));
    ws.createSkill('s', '');
    fs.symlinkSync('/etc/hostname', path.join(ws.skillsDir, 's', 'link'));
    expect(ws.listSkillFiles('s')).toEqual(['SKILL.md']);
  });

  it('引用プレフィックスは長い順に評価', async () => {
    const d = tmpDir();
    write(d, 'k/a.md', '#');
    const svc = new CitationService(new KnowledgeService(single(path.join(d, 'k'))), [
      { dir: d, kpath: 'default' },
      { dir: path.join(d, 'k'), kpath: 'default' },
    ]);
    expect(svc.linkify(`${path.join(d, 'k', 'a.md')}`).citations).toEqual([{ path: 'default/a.md' }]);
  });

  it('本文なしでセッションを作成できる', async () => {
    const t = await setup();
    const a = await login(t.app);
    const r = await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf);
    expect(r.body.session.title).toBe('新しいチャット');
  });

  it('エージェントが outputs を削除しても回答できる', async () => {
    const t = await setup();
    t.runner.impl = async (input) => {
      fs.rmSync(input.outputDir, { recursive: true });
      return { text: 'ok' };
    };
    const a = await login(t.app);
    const sid = (await a.agent.post('/api/sessions').set('x-xsrf-token', a.xsrf)).body.session.id;
    const r = await a.agent.post(`/api/sessions/${sid}/messages`).set('x-xsrf-token', a.xsrf).send({ content: 'q' });
    const ev = parseSse(r.text).find((e) => e.event === 'assistant_message')!;
    expect(ev.data.message).toMatchObject({ status: 'ok', content: 'ok', files: [] });
  });
});
