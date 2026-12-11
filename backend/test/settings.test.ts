import { openDatabase } from '../src/db/database';
import { SettingsRepository } from '../src/repositories/settings.repository';
import { defaultSettings, SECRET_MASK, SettingsService } from '../src/services/settings.service';

function svc(allowMockAgent = false, defaultRunner?: 'codex' | 'mock') {
  const repo = new SettingsRepository(openDatabase(':memory:'));
  return { repo, s: new SettingsService(repo, { allowMockAgent, defaultRunner }) };
}

describe('SettingsService', () => {
  it('未保存時は既定値(既定ランナーを反映)', () => {
    expect(svc().s.get()).toEqual(defaultSettings());
    expect(svc(true, 'mock').s.get().agent.runner).toBe('mock');
  });

  it('部分更新を保存・キャッシュし、リスナーへ通知する', () => {
    const { repo, s } = svc();
    const l = jest.fn();
    s.onChange(l);
    const next = s.update({ history: { compressThreshold: 20 }, app: { title: 'T' } });
    expect(next.history.compressThreshold).toBe(20);
    expect(next.history.keepRecent).toBe(4);
    expect(l).toHaveBeenCalledWith(next);
    expect(repo.get('app')).toEqual(next);
    // 新しいインスタンスでも保存値が読める
    expect(new SettingsService(repo, { allowMockAgent: false }).get().app.title).toBe('T');
  });

  it('保存値に欠けたキーは既定値で補完、不正な保存値は既定値', () => {
    const { repo } = svc();
    repo.set('app', { app: { title: 'X' } });
    expect(new SettingsService(repo, { allowMockAgent: false }).get().app).toEqual({ title: 'X', welcomeMessage: defaultSettings().app.welcomeMessage });
    repo.set('app', { history: { compressThreshold: -1 } });
    expect(new SettingsService(repo, { allowMockAgent: false }).get()).toEqual(defaultSettings());
  });

  it('API キーはマスクして返し、マスク値で更新しても保持する', () => {
    const { s } = svc();
    expect(s.getMasked().llm.apiKey).toBe('');
    s.update({ llm: { apiKey: 'sk-1' }, lightModel: { apiKey: 'sk-2' } });
    expect(s.getMasked().llm.apiKey).toBe(SECRET_MASK);
    expect(s.getMasked().lightModel.apiKey).toBe(SECRET_MASK);
    s.update({ llm: { apiKey: SECRET_MASK }, lightModel: { apiKey: SECRET_MASK } });
    expect(s.get().llm.apiKey).toBe('sk-1');
    expect(s.get().lightModel.apiKey).toBe('sk-2');
  });

  it.each([
    [null, '設定の形式が不正です'],
    [[], '設定の形式が不正です'],
    [{ unknown: {} }, '不明な設定セクション: unknown'],
    [{ llm: 1 }, 'llm の形式が不正です'],
    [{ llm: null }, 'llm の形式が不正です'],
  ])('形式不正 %p', (patch, msg) => {
    expect(() => svc().s.update(patch)).toThrow(msg);
  });

  it('値の検証エラーは details 付き', () => {
    const { s } = svc();
    try {
      s.update({ history: { compressThreshold: 3, keepRecent: 5 }, guardrail: { blockedPatterns: ['('] } });
      fail('should throw');
    } catch (e) {
      const details = (e as { details: Array<{ path: string }> }).details.map((d) => d.path);
      expect(details).toEqual(expect.arrayContaining(['history.keepRecent', 'guardrail.blockedPatterns.0']));
    }
  });

  it('mock ランナーは許可時のみ', () => {
    expect(() => svc(false).s.update({ agent: { runner: 'mock' } })).toThrow('mock エージェントはテスト環境でのみ利用できます');
    expect(svc(true).s.update({ agent: { runner: 'mock' } }).agent.runner).toBe('mock');
  });

  it('既定の禁止パターンはすべて正規表現として有効', () => {
    for (const p of defaultSettings().guardrail.blockedPatterns) expect(() => new RegExp(p, 'iu')).not.toThrow();
  });
});
