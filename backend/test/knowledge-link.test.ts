import fs from 'node:fs';
import path from 'node:path';
import { placeKnowledge, removeRunDir } from '../src/services/agent/knowledge-link';
import { tmpDir, write } from './helpers';

describe('ナレッジのリンク', () => {
  let dir: string;
  let kb: string;
  let runDir: string;
  let link: string;

  beforeEach(() => {
    dir = tmpDir();
    kb = path.join(dir, 'kb');
    runDir = path.join(dir, 'run');
    link = path.join(runDir, 'knowledge', 'default');
    write(kb, 'a/b.md', '本文');
    write(kb, '.git/config', '隠し');
    write(dir, 'outside.txt', '外');
    fs.symlinkSync(path.join(dir, 'outside.txt'), path.join(kb, 'out.txt'));
    fs.mkdirSync(path.dirname(link), { recursive: true });
  });
  afterEach(() => jest.restoreAllMocks());

  it('リンクを張り、作業ディレクトリを消してもナレッジは残る', async () => {
    await placeKnowledge(kb, link);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    removeRunDir(runDir);
    expect(fs.existsSync(runDir)).toBe(false);
    expect(fs.readFileSync(path.join(kb, 'a/b.md'), 'utf8')).toBe('本文');
  });

  it('リンクを作れない・読めないときは写す(隠しファイルと外を指すリンクは除き、中を指すリンクは実体を写す。知らせるのは 1 回)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    fs.symlinkSync(path.join(kb, 'a'), path.join(kb, 'latest'));
    fs.symlinkSync(kb, path.join(kb, 'a', 'loop'));
    jest.spyOn(fs, 'symlinkSync').mockImplementationOnce(() => {
      throw new Error('EPERM');
    });
    await placeKnowledge(kb, link);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(link, 'a/b.md'), 'utf8')).toBe('本文');
    expect(fs.readFileSync(path.join(link, 'latest/b.md'), 'utf8')).toBe('本文');
    expect(fs.existsSync(path.join(link, '.git'))).toBe(false);
    expect(fs.existsSync(path.join(link, 'out.txt'))).toBe(false);
    expect(fs.existsSync(path.join(link, 'a/loop'))).toBe(false);

    // 張れたが読めないリンク(ネットワーク上の場所へのジャンクションなど)は外して写す。読めないファイルは飛ばす
    warn.mockClear();
    const second = path.join(runDir, 'knowledge', 'second');
    jest.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
      throw new Error('EIO');
    });
    jest.spyOn(fs.promises, 'copyFile').mockRejectedValueOnce(new Error('EACCES'));
    await placeKnowledge(kb, second);
    expect(fs.lstatSync(second).isSymbolicLink()).toBe(false);
    expect(warn.mock.calls.some(([m]) => String(m).includes('EACCES'))).toBe(true);
    expect(warn.mock.calls.some(([m]) => String(m).includes('質問のたびに写します'))).toBe(false);

    removeRunDir(runDir);
    expect(fs.existsSync(path.join(kb, 'a/b.md'))).toBe(true);
  });

  it('ナレッジを置いていない・存在しない作業ディレクトリや、runs に残ったファイルも消せる', () => {
    write(dir, 'x.subagents.jsonl', '{}');
    removeRunDir(path.join(dir, 'x.subagents.jsonl'));
    expect(fs.existsSync(path.join(dir, 'x.subagents.jsonl'))).toBe(false);
    removeRunDir(path.join(dir, 'none'));
    fs.rmSync(path.join(runDir, 'knowledge'), { recursive: true });
    removeRunDir(runDir);
    expect(fs.existsSync(runDir)).toBe(false);
  });
});
