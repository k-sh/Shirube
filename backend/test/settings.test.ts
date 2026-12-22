import { openDatabase } from '../src/db/database';
import { SettingsRepository } from '../src/repositories/settings.repository';
import {
  availableModels,
  DEFAULT_BASE_URLS,
  defaultSettings,
  NO_MODEL_MESSAGE,
  resolveModel,
  resolveSystem,
  SECRET_MASK,
  SettingsService,
  validateModel,
  validateSystem,
} from '../src/services/settings.service';

function svc(allowMockAgent = false, defaultRunner?: 'codex' | 'mock') {
  const repo = new SettingsRepository(openDatabase(':memory:'));
  return { repo, s: new SettingsService(repo, { allowMockAgent, defaultRunner }) };
}

describe('SettingsService', () => {
  it('未保存時は既定値(既定ランナーを反映)。既定のモデルは空で、軽量モデルの接続先種別は Ollama', () => {
    expect(svc().s.get()).toEqual(defaultSettings());
    expect(svc(true, 'mock').s.get().agent.runner).toBe('mock');
    expect(defaultSettings().llm.model).toBe('');
    expect(defaultSettings().lightModel.provider).toBe('ollama');
  });

  it('既定のモデルが空なら、選べるモデルに入れず、使うときはエラー', () => {
    const s = defaultSettings();
    expect(availableModels(s)).toEqual([]);
    expect(() => resolveModel(s, null)).toThrow(NO_MODEL_MESSAGE);
    s.llm.models = ['a'];
    expect(resolveModel(s, 'a')).toBe('a');
    expect(() => resolveModel(s, 'zzz')).toThrow(NO_MODEL_MESSAGE);
  });

  it('軽量モデルの接続先種別が OpenAI なら API キーが必要', () => {
    const { s } = svc();
    expect(() => s.update({ lightModel: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: '' } })).toThrow(
      expect.objectContaining({ details: [{ path: 'lightModel.apiKey', message: 'OpenAI では API キーが必要です' }] }),
    );
    expect(s.update({ lightModel: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k' } }).lightModel.provider).toBe('openai');
    expect(() => s.update({ lightModel: { provider: 'bogus' } })).toThrow('設定値が不正です');
  });

  it('draft: 保存せずに重ね、伏せ字のキーは保存済みと同じ URL のときだけ使う。形式の誤りは拒む', () => {
    const { s } = svc();
    s.update({ lightModel: { baseUrl: 'http://lm/v1', apiKey: 'k' } });
    expect(s.draft({ lightModel: { apiKey: '********' } }).lightModel.apiKey).toBe('k');
    expect(s.draft({ lightModel: { baseUrl: 'http://x/v1', apiKey: '********' } }).lightModel.apiKey).toBe('');
    expect(s.get().lightModel.baseUrl).toBe('http://lm/v1');
    expect(() => s.draft(null)).toThrow('設定の形式が不正です');
    expect(() => s.draft({ llm: 1 })).toThrow('llm の形式が不正です');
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
    expect(new SettingsService(repo, { allowMockAgent: false }).get().app).toEqual({
      title: 'X',
      welcomeMessage: defaultSettings().app.welcomeMessage,
      systems: [],
      systemHarness: {},
      formatRules: [],
    });
    repo.set('app', { history: { compressThreshold: -1 } });
    expect(new SettingsService(repo, { allowMockAgent: false }).get()).toEqual(defaultSettings());
  });

  it('対象システム: 案内できるシステムだけを許し、外されたものは指定なしへ解決', () => {
    const { s } = svc();
    const next = s.update({ app: { systems: ['system1', 'system2'] } });
    expect(validateSystem(next, 'system2')).toBe('system2');
    for (const v of [null, undefined, '']) expect(validateSystem(next, v)).toBeNull();
    for (const v of ['other', 1]) expect(() => validateSystem(next, v)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    expect(resolveSystem(next, 'system1')).toBe('system1');
    expect(resolveSystem(next, 'removed')).toBeNull();
    expect(resolveSystem(next, null)).toBeNull();
  });

  it('システムとスキルの紐付け: 保存した値を丸ごと置き換え、不正な形・多すぎる指定は拒否', () => {
    const { s } = svc();
    expect(s.update({ app: { systemHarness: { a: { skills: ['x'] }, b: { skills: [] } } } }).app.systemHarness).toEqual({
      a: { skills: ['x'], subagents: [], hooks: [] },
      b: { skills: [], subagents: [], hooks: [] },
    });
    expect(s.update({ app: { systemHarness: { c: { skills: ['y'] } } } }).app.systemHarness).toEqual({ c: { skills: ['y'], subagents: [], hooks: [] } });
    expect(() => s.update({ app: { systemHarness: { a: { skills: [''] } } } })).toThrow();
    expect(() => s.update({ app: { systemHarness: { a: { skills: ['../x'] } } } })).toThrow();
    expect(s.update({ app: { systemHarness: { d: { skills: [], subagents: ['sub-1'], hooks: ['h1'] } } } }).app.systemHarness.d).toEqual({
      skills: [],
      subagents: ['sub-1'],
      hooks: ['h1'],
    });
    expect(() => s.update({ app: { systemHarness: { a: { skills: [], subagents: ['Bad Name'] } } } })).toThrow();
    expect(() => s.update({ app: { systemHarness: { a: { skills: [], hooks: ['../h'] } } } })).toThrow();
    expect(() => s.update({ app: { systemHarness: { a: { skills: Array.from({ length: 101 }, (_, i) => `s${i}`) } } } })).toThrow();
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`sys${i}`, { skills: [] }]));
    expect(() => s.update({ app: { systemHarness: many } })).toThrow();
  });

  it('選択可能なモデル: 既定のモデルを先頭に重複なし、空白除去、許可外は拒否・既定へ解決', () => {
    const { s } = svc();
    const next = s.update({ llm: { model: 'base', models: [' fast ', 'base', 'fast', 'big'] } });
    expect(next.llm.models).toEqual(['fast', 'base', 'big']);
    expect(availableModels(next)).toEqual(['base', 'fast', 'big']);
    expect(validateModel(next, 'big')).toBe('big');
    for (const v of [null, undefined, '']) expect(validateModel(next, v)).toBeNull();
    for (const v of ['other', 1]) expect(() => validateModel(next, v)).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    expect(resolveModel(next, 'fast')).toBe('fast');
    expect(resolveModel(next, 'removed')).toBe('base');
    expect(resolveModel(next, null)).toBe('base');
    // 配列以外・空のモデル名は検証エラー
    expect(() => s.update({ llm: { models: 'x' } })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() => s.update({ llm: { models: [1] } })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() => s.update({ llm: { models: ['  '] } })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });

  it('Wire API は実行方式と接続先種別から決まり、指定値や旧保存値(chat)は無視する', () => {
    const { repo, s } = svc(false, 'codex');
    for (const provider of ['ollama', 'litellm', 'vllm', 'llamacpp', 'openai-compatible', 'openai'] as const) {
      expect(s.update({ llm: { provider, apiKey: 'k', wireApi: 'chat' } }).llm.wireApi).toBe('responses');
    }
    repo.set('app', { llm: { provider: 'litellm', wireApi: 'chat' } });
    expect(new SettingsService(repo, { allowMockAgent: false, defaultRunner: 'codex' }).get().llm).toMatchObject({ provider: 'litellm', wireApi: 'responses' });
  });

  it('実行方式と接続先種別の全組み合わせ: 使えるものは API 形式を導出し、使えないものは llm.provider の 400', () => {
    const providers = ['ollama', 'litellm', 'vllm', 'llamacpp', 'openai-compatible', 'openai'] as const;
    const expected: Record<string, Record<string, string | null>> = {
      codex: { ollama: 'responses', litellm: 'responses', vllm: 'responses', llamacpp: 'responses', 'openai-compatible': 'responses', openai: 'responses' },
      opencode: {
        ollama: 'chat-completions',
        litellm: 'chat-completions',
        vllm: 'chat-completions',
        llamacpp: 'chat-completions',
        'openai-compatible': 'chat-completions',
        openai: 'chat-completions',
      },
      'copilot-cli': {
        ollama: 'chat-completions',
        litellm: 'chat-completions',
        vllm: 'chat-completions',
        llamacpp: 'chat-completions',
        'openai-compatible': 'chat-completions',
        openai: 'responses',
      },
      'claude-code': {
        ollama: 'anthropic-messages',
        litellm: 'anthropic-messages',
        vllm: 'anthropic-messages',
        llamacpp: 'anthropic-messages',
        'openai-compatible': null,
        openai: null,
      },
      'gemini-cli': { ollama: null, litellm: 'gemini', vllm: null, llamacpp: null, 'openai-compatible': null, openai: null },
      'original-agent': {
        ollama: 'chat-completions',
        litellm: 'chat-completions',
        vllm: 'chat-completions',
        llamacpp: 'chat-completions',
        'openai-compatible': 'chat-completions',
        openai: 'chat-completions',
      },
      mock: { ollama: 'responses', litellm: 'responses', vllm: 'responses', llamacpp: 'responses', 'openai-compatible': 'responses', openai: 'responses' },
    };
    for (const [runner, byProvider] of Object.entries(expected)) {
      for (const provider of providers) {
        const { s } = svc(true);
        const patch = { agent: { runner }, llm: { provider, apiKey: 'k' } };
        if (byProvider[provider] === null) {
          expect(() => s.update(patch)).toThrow(expect.objectContaining({ code: 'VALIDATION', details: [expect.objectContaining({ path: 'llm.provider' })] }));
        } else {
          expect(s.update(patch).llm.wireApi).toBe(byProvider[provider]);
        }
      }
    }
  });

  it('知らない方式は、保存値なら既定値へ戻り、入力なら 400(例外で落ちない)', () => {
    const { repo, s } = svc();
    repo.set('app', { agent: { runner: 'foo' } });
    expect(new SettingsService(repo, { allowMockAgent: false }).get()).toEqual(defaultSettings());
    expect(() => s.update({ agent: { runner: 'foo' } as never })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });

  it('openai は API キーが必要(llm.apiKey の 400)。伏せ字のまま送れば保存済みのキーを使う', () => {
    const { s } = svc();
    expect(() => s.update({ llm: { provider: 'openai' } })).toThrow(
      expect.objectContaining({ details: [{ path: 'llm.apiKey', message: 'OpenAI では API キーが必要です' }] }),
    );
    // 空白だけのキーも空として扱う
    expect(() => s.update({ llm: { provider: 'openai', apiKey: '   ' } })).toThrow(
      expect.objectContaining({ details: [expect.objectContaining({ path: 'llm.apiKey' })] }),
    );
    s.update({ llm: { provider: 'openai', apiKey: 'sk-1' } });
    expect(s.update({ llm: { apiKey: SECRET_MASK } }).llm.apiKey).toBe('sk-1');
    // 使えない組み合わせとキーなしが重なれば両方を返す
    expect(() => s.update({ agent: { runner: 'claude-code' }, llm: { provider: 'openai', apiKey: '' } })).toThrow(
      expect.objectContaining({ details: [expect.objectContaining({ path: 'llm.provider' }), expect.objectContaining({ path: 'llm.apiKey' })] }),
    );
  });

  it('get() は使えない組み合わせの保存値でも落とさず、新しい項目は既定値で補う', () => {
    const { repo } = svc();
    repo.set('app', { agent: { runner: 'gemini-cli' }, llm: { provider: 'openai', apiKey: '' } });
    const g = new SettingsService(repo, { allowMockAgent: false }).get();
    expect(g.agent).toMatchObject({ runner: 'gemini-cli', opencodePath: 'opencode', claudePath: 'claude', geminiPath: 'gemini' });
    expect(g.llm).toMatchObject({ provider: 'openai', wireApi: 'responses' });
  });

  it('既定値は方式で使える最初の接続先とそのベース URL(gemini-cli は LiteLLM)', () => {
    expect(defaultSettings('codex').llm).toMatchObject({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', wireApi: 'responses' });
    expect(defaultSettings('claude-code').llm).toMatchObject({ provider: 'ollama', wireApi: 'anthropic-messages' });
    expect(defaultSettings('gemini-cli').llm).toMatchObject({ provider: 'litellm', baseUrl: 'http://127.0.0.1:4000/v1', wireApi: 'gemini' });
    expect(DEFAULT_BASE_URLS.openai).toBe('https://api.openai.com/v1');
    expect(DEFAULT_BASE_URLS.vllm).toBe('http://127.0.0.1:8000/v1');
    expect(DEFAULT_BASE_URLS.llamacpp).toBe('http://127.0.0.1:8080/v1');
  });

  it('同時接続数・タイムアウトは llm セクション。旧形式(agent セクション)の保存値を引き継ぐ', () => {
    const { repo, s } = svc();
    expect(s.get().llm).toMatchObject({ maxConcurrent: 2, timeoutSec: 300 });
    repo.set('app', { agent: { maxConcurrent: 5, timeoutSec: 60, sandbox: 'read-only' } });
    let loaded = new SettingsService(repo, { allowMockAgent: false }).get();
    expect(loaded.llm).toMatchObject({ maxConcurrent: 5, timeoutSec: 60 });
    expect(loaded.agent).not.toHaveProperty('maxConcurrent');
    expect(loaded.agent.sandbox).toBe('read-only');
    // 新形式の値があればそちらを優先
    repo.set('app', { llm: { maxConcurrent: 7 }, agent: { maxConcurrent: 5 } });
    loaded = new SettingsService(repo, { allowMockAgent: false }).get();
    expect(loaded.llm.maxConcurrent).toBe(7);
    // 範囲外は検証エラー
    expect(() => s.update({ llm: { maxConcurrent: 0 } })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
    expect(() => s.update({ llm: { timeoutSec: 5 } })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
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

describe('表示形式の規則(app.formatRules)', () => {
  const save = (formatRules: unknown) => svc().s.update({ app: { formatRules } });
  const issues = (formatRules: unknown): string[] => {
    try {
      save(formatRules);
      return [];
    } catch (e) {
      return (e as { details: { path: string }[] }).details.map((d) => d.path);
    }
  };

  it('正規化して保存する', () => {
    const s = save([
      { type: 'ext', value: 'DDL', format: 'sql' },
      { type: 'ext', value: '.Pc', format: 'c' },
      { type: 'name', value: 'Jenkinsfile', format: 'plain' },
      { type: 'dir', value: ' db/schema/ ', format: 'json' },
      { type: 'dir', value: 'docs', format: 'markdown' },
    ]);
    expect(s.app.formatRules).toEqual([
      { type: 'ext', value: '.ddl', format: 'sql' },
      { type: 'ext', value: '.pc', format: 'c' },
      { type: 'name', value: 'Jenkinsfile', format: 'plain' },
      { type: 'dir', value: 'db/schema', format: 'json' },
      { type: 'dir', value: 'docs', format: 'markdown' },
    ]);
  });

  it('不正な値は項目を特定できるエラーになる', () => {
    expect(issues([{ type: 'ext', value: '.a.b', format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    expect(issues([{ type: 'ext', value: 'x'.repeat(21), format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    expect(issues([{ type: 'name', value: 'a/b', format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    expect(issues([{ type: 'name', value: 'a\\b', format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    expect(issues([{ type: 'name', value: '..', format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    expect(issues([{ type: 'name', value: 'x'.repeat(101), format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    expect(issues([{ type: 'name', value: 'a\0', format: 'sql' }])).toEqual(['app.formatRules.0.value']);
    for (const dir of ['/etc', '../x', 'a/../b', 'a/..', './a', '\\a', 'a\\b', '/', 'a//b']) {
      expect(issues([{ type: 'dir', value: dir, format: 'json' }])).toEqual(['app.formatRules.0.value']);
    }
    expect(issues([{ type: 'ext', value: '.ddl', format: 'cobol' }])).toEqual(['app.formatRules.0.format']);
    expect(issues([{ type: 'glob', value: '*', format: 'sql' }])).toEqual(['app.formatRules.0.type']);
    expect(issues([{ type: 'ext', value: '', format: 'sql' }])).toEqual(['app.formatRules.0.value']);
  });

  it('100 件まで', () => {
    const rule = { type: 'ext', value: '.ddl', format: 'sql' };
    expect(save(Array(100).fill(rule)).app.formatRules).toHaveLength(100);
    expect(issues(Array(101).fill(rule))).toEqual(['app.formatRules']);
  });
});
