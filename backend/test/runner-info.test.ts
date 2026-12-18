import { apiFormat, isRunner, compatibleProviders, runnerInfo, runnerInfos, serverRoot } from '../src/services/agent/runner-info';

describe('runner-info', () => {
  it('6 つの方式が表にあり、コピーを変えても正本は変わらない', () => {
    const list = runnerInfos();
    expect(list.map((r) => r.id)).toEqual(['codex', 'opencode', 'claude-code', 'gemini-cli', 'direct', 'mock']);
    list[0].label = 'x';
    expect(runnerInfo('codex').label).toBe('Codex CLI');
  });

  it('isRunner: 表にある方式だけ true', () => {
    expect(isRunner('codex')).toBe(true);
    expect(isRunner('foo')).toBe(false);
    expect(isRunner(undefined)).toBe(false);
  });

  it('OS のサンドボックスがあるのは Codex だけ(direct・mock は対象外)', () => {
    const sandbox = Object.fromEntries(runnerInfos().map((r) => [r.id, r.osSandbox]));
    expect(sandbox).toEqual({ codex: true, opencode: false, 'claude-code': false, 'gemini-cli': false, direct: null, mock: null });
  });

  it('apiFormat / compatibleProviders', () => {
    expect(apiFormat('codex', 'openai')).toBe('responses');
    expect(apiFormat('opencode', 'openai')).toBe('chat-completions');
    expect(apiFormat('claude-code', 'openai')).toBeNull();
    expect(apiFormat('gemini-cli', 'litellm')).toBe('gemini');
    expect(compatibleProviders('claude-code')).toEqual(['ollama', 'litellm']);
    expect(compatibleProviders('gemini-cli')).toEqual(['litellm']);
  });

  it('serverRoot は末尾の / と /v1 を除く', () => {
    expect(serverRoot('http://h:4000/v1')).toBe('http://h:4000');
    expect(serverRoot('http://h:4000/v1/')).toBe('http://h:4000');
    expect(serverRoot('http://h/proxy/v1')).toBe('http://h/proxy');
    expect(serverRoot('http://h:4000')).toBe('http://h:4000');
  });
});
