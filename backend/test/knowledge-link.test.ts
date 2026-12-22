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

  it('リンクを張り、作業ディレクトリを消してもナレッジは残る', () => {
    placeKnowledge(kb, link);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    removeRunDir(runDir);
    expect(fs.existsSync(runDir)).toBe(false);
    expect(fs.readFileSync(path.join(kb, 'a/b.md'), 'utf8')).toBe('本文');
  });

  it('リンクを作れない・読めないときは、隠しファイルとリンクを除いて写す(知らせるのは 1 回)', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(fs, 'symlinkSync').mockImplementationOnce(() => {
      throw new Error('EPERM');
    });
    placeKnowledge(kb, link);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(false);
    expect(fs.readFileSync(path.join(link, 'a/b.md'), 'utf8')).toBe('本文');
    expect(fs.existsSync(path.join(link, '.git'))).toBe(false);
    expect(fs.existsSync(path.join(link, 'out.txt'))).toBe(false);

    // 張れたが読めないリンク(ネットワーク上の場所へのジャンクションなど)は外して写す
    const second = path.join(runDir, 'knowledge', 'second');
    jest.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
      throw new Error('EIO');
    });
    placeKnowledge(kb, second);
    expect(fs.lstatSync(second).isSymbolicLink()).toBe(false);
    expect(fs.existsSync(path.join(second, 'a/b.md'))).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);

    removeRunDir(runDir);
    expect(fs.existsSync(path.join(kb, 'a/b.md'))).toBe(true);
  });

  it('ナレッジを置いていない・存在しない作業ディレクトリも消せる', () => {
    removeRunDir(path.join(dir, 'none'));
    fs.rmSync(path.join(runDir, 'knowledge'), { recursive: true });
    removeRunDir(runDir);
    expect(fs.existsSync(runDir)).toBe(false);
  });
});
