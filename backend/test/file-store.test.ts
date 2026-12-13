import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from '../src/db/database';
import { createRepositories } from '../src/repositories';
import { toPublicFile } from '../src/repositories/file.repository';
import { FileStore, mimeOf, sanitizeFileName } from '../src/services/file-store.service';
import { defaultSettings } from '../src/services/settings.service';
import { tmpDir } from './helpers';

function setup() {
  const dir = tmpDir();
  const repos = createRepositories(openDatabase(':memory:'));
  const u = repos.users.create({ username: 'u', displayName: 'u', passwordHash: 'h', role: 'user' });
  const sess = repos.sessions.create(u.id, 't');
  const s = defaultSettings();
  let now = new Date('2026-01-01T00:00:00Z');
  const store = new FileStore(
    dir,
    repos.files,
    repos.audit,
    () => s,
    () => now,
  );
  return { dir, repos, u, sess, s, store, setNow: (d: Date) => (now = d) };
}

describe('helpers', () => {
  it('mimeOf', () => {
    expect(mimeOf('a.PNG')).toBe('image/png');
    expect(mimeOf('a.unknown')).toBe('application/octet-stream');
  });
  it('sanitizeFileName', () => {
    expect(sanitizeFileName('../../etc/pa<ss>wd')).toBe('pa_ss_wd');
    expect(sanitizeFileName('C:\\x\\..hidden')).toBe('_hidden');
    expect(sanitizeFileName('')).toBe('file');
    expect(sanitizeFileName('日本語.txt')).toBe('日本語.txt');
  });
});

describe('FileStore', () => {
  it('アップロードを保存し期限を設定する', () => {
    const { store, u, sess, s, repos } = setup();
    s.files.retentionDays = 2;
    const row = store.saveUpload(u.id, sess.id, 'a.txt', Buffer.from('hello'));
    expect(row).toMatchObject({ kind: 'upload', original_name: 'a.txt', size: 5, mime: 'text/plain; charset=utf-8', expires_at: '2026-01-03T00:00:00.000Z' });
    expect(fs.readFileSync(store.blobPath(row.id), 'utf8')).toBe('hello');
    expect(store.getOwned(row.id, u.id).id).toBe(row.id);
    expect(repos.files.listBySession(sess.id)).toHaveLength(1);
  });

  it('拡張子・サイズを検証する', () => {
    const { store, u, sess, s } = setup();
    expect(() => store.saveUpload(u.id, sess.id, 'a.exe', Buffer.from('x'))).toThrow('この形式のファイルは添付できません: .exe');
    expect(() => store.saveUpload(u.id, sess.id, 'noext', Buffer.from('x'))).toThrow('(拡張子なし)');
    s.files.maxUploadMb = 0.000001;
    expect(() => store.saveUpload(u.id, sess.id, 'a.txt', Buffer.from('xxxx'))).toThrow(expect.objectContaining({ code: 'TOO_LARGE' }));
  });

  it('他人・期限切れ・不正 ID は 404', () => {
    const { store, u, sess, setNow } = setup();
    const row = store.saveUpload(u.id, sess.id, 'a.txt', Buffer.from('x'));
    expect(() => store.getOwned(row.id, u.id + 1)).toThrow('ファイルが見つかりません');
    expect(() => store.getOwned('../x', u.id)).toThrow('ファイルが見つかりません');
    expect(() => store.blobPath('../x')).toThrow('ファイルが見つかりません');
    setNow(new Date('2026-02-01T00:00:00Z'));
    expect(() => store.getOwned(row.id, u.id)).toThrow('ファイルの保存期限が切れています');
  });

  it('実体が無い場合も期限切れ扱い', () => {
    const { store, u, sess } = setup();
    const row = store.saveUpload(u.id, sess.id, 'a.txt', Buffer.from('x'));
    store.removeBlob(row.id);
    expect(() => store.getOwned(row.id, u.id)).toThrow('期限');
  });

  it('生成ファイルを登録し、公開形式に変換できる', () => {
    const { store, u, sess, dir } = setup();
    const src = path.join(dir, 'out.csv');
    fs.writeFileSync(src, 'a,b');
    const row = store.registerOutput(u.id, sess.id, src, 'out.csv');
    expect(row).toMatchObject({ kind: 'output', message_id: null, size: 3 });
    expect(toPublicFile(row, new Date('2026-01-01T00:00:00Z'))).toMatchObject({ name: 'out.csv', expired: false, url: `/api/files/${row.id}/content` });
    expect(toPublicFile(row).expired).toBe(true);
  });

  it('cleanup: 期限切れファイルと古い実行ディレクトリを削除', () => {
    const { store, u, sess, setNow, repos } = setup();
    const a = store.saveUpload(u.id, sess.id, 'a.txt', Buffer.from('x'));
    const oldRun = path.join(store.runsDir, 'old');
    fs.mkdirSync(oldRun);
    fs.utimesSync(oldRun, new Date('2025-01-01'), new Date('2025-01-01'));
    fs.mkdirSync(path.join(store.runsDir, 'new'));
    // 何も期限切れでない場合(runs は現在時刻基準で new は残る)
    setNow(new Date('2026-01-01T00:00:00Z'));
    expect(store.cleanup()).toEqual({ files: 0, runs: 1 });
    setNow(new Date('2026-03-01T00:00:00Z'));
    expect(store.cleanup().files).toBe(1);
    expect(repos.files.findById(a.id)).toBeUndefined();
    expect(fs.existsSync(store.blobPath(a.id))).toBe(false);
    expect(repos.audit.list(10).filter((l) => l.action === 'cleanup')).toHaveLength(2);
    expect(store.cleanup()).toEqual({ files: 0, runs: 0 });
  });

  it('startScheduler: 即時実行し、間隔ごとに再実行、停止できる', () => {
    jest.useFakeTimers();
    const { store, s } = setup();
    s.files.cleanupIntervalMin = 1;
    const spy = jest.spyOn(store, 'cleanup');
    const stop = store.startScheduler();
    expect(spy).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60_000);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const err = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.advanceTimersByTime(60_000);
    expect(err).toHaveBeenCalled();
    stop();
    jest.advanceTimersByTime(120_000);
    expect(spy).toHaveBeenCalledTimes(3);
    jest.useRealTimers();
    err.mockRestore();
  });
});
