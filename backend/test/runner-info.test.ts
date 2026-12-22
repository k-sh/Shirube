import { apiFormat, isRunner, compatibleProviders, runnerInfo, runnerInfos, serverRoot } from '../src/services/agent/runner-info';

describe('runner-info', () => {
  it('7 つの方式が表にあり、コピーを変えても正本は変わらない', () => {
    const list = runnerInfos();
    expect(list.map((r) => r.id)).toEqual(['original-agent', 'claude-code', 'codex', 'gemini-cli', 'copilot-cli', 'opencode', 'mock']);
    list[0].label = 'x';
    expect(runnerInfo('codex').label).toBe('Codex CLI');
  });

  it('isRunner: 表にある方式だけ true', () => {
    expect(isRunner('codex')).toBe(true);
    expect(isRunner('foo')).toBe(false);
    expect(isRunner(undefined)).toBe(false);
  });

  it('OS のサンドボックスがあるのは Codex だけ(original-agent・mock は対象外)', () => {
    const sandbox = Object.fromEntries(runnerInfos().map((r) => [r.id, r.osSandbox]));
    expect(sandbox).toEqual({
      codex: true,
      opencode: false,
      'claude-code': false,
      'gemini-cli': false,
      'copilot-cli': false,
      'original-agent': null,
      mock: null,
    });
  });

  it('apiFormat / compatibleProviders', () => {
    expect(apiFormat('codex', 'openai')).toBe('responses');
    expect(apiFormat('opencode', 'openai')).toBe('chat-completions');
    expect(apiFormat('claude-code', 'openai')).toBeNull();
    expect(apiFormat('gemini-cli', 'litellm')).toBe('gemini');
    expect(compatibleProviders('claude-code')).toEqual(['ollama', 'litellm', 'vllm', 'llamacpp']);
    // vLLM・llama.cpp: Codex は Responses API、OpenCode は Chat Completions API、Claude Code は Anthropic Messages API、Gemini CLI は使えない
    expect(apiFormat('codex', 'vllm')).toBe('responses');
    expect(apiFormat('opencode', 'llamacpp')).toBe('chat-completions');
    expect(apiFormat('claude-code', 'llamacpp')).toBe('anthropic-messages');
    expect(apiFormat('gemini-cli', 'vllm')).toBeNull();
    expect(compatibleProviders('gemini-cli')).toEqual(['litellm']);
    // Copilot CLI: OpenAI の API だけ Responses API、ほかは Chat Completions API
    expect(apiFormat('copilot-cli', 'openai')).toBe('responses');
    expect(apiFormat('copilot-cli', 'ollama')).toBe('chat-completions');
    expect(compatibleProviders('copilot-cli')).toEqual(['ollama', 'litellm', 'vllm', 'llamacpp', 'openai-compatible', 'openai']);
  });

  it('serverRoot は末尾の / と /v1 を除く', () => {
    expect(serverRoot('http://h:4000/v1')).toBe('http://h:4000');
    expect(serverRoot('http://h:4000/v1/')).toBe('http://h:4000');
    expect(serverRoot('http://h/proxy/v1')).toBe('http://h/proxy');
    expect(serverRoot('http://h:4000')).toBe('http://h:4000');
  });
});
