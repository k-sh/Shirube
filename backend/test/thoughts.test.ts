import { THOUGHT_MAX_CHARS, THOUGHT_MAX_STEPS, ThoughtCollector } from '../src/services/agent/thoughts';

describe('ThoughtCollector', () => {
  it('サーバの絶対パスを長いものから置き換え、空は捨て、長さを文字単位で切り詰める', () => {
    const c = new ThoughtCollector([
      { from: '/data/runs/abc/', to: '.' },
      { from: '/srv/kb/system1', to: './knowledge/system1/' },
      { from: '/data/runs/abc/knowledge/system1', to: './knowledge/system1' },
      { from: '/', to: 'x' },
    ]);
    expect(c.add({ kind: 'command', text: ' rg x /data/runs/abc/knowledge/ && ls /data/runs/abc ' })).toEqual({
      kind: 'command',
      text: 'rg x ./knowledge/ && ls .',
    });
    expect(c.add({ kind: 'command', text: 'rg x /srv/kb/system1/a.md /data/runs/abc/knowledge/system1/b.md' })).toEqual({
      kind: 'command',
      text: 'rg x ./knowledge/system1/a.md ./knowledge/system1/b.md',
    });
    expect(c.add({ kind: 'reasoning', text: '  \n ' })).toBeNull();
    const long = c.add({ kind: 'reasoning', text: '😀'.repeat(THOUGHT_MAX_CHARS + 5) });
    expect(long?.text).toBe(`${'😀'.repeat(THOUGHT_MAX_CHARS)}…`);
    expect(c.steps).toHaveLength(3);
  });

  it('件数の上限を超えたものは記録しない', () => {
    const c = new ThoughtCollector([]);
    for (let i = 0; i < THOUGHT_MAX_STEPS; i++) expect(c.add({ kind: 'reasoning', text: `t${i}` })).not.toBeNull();
    expect(c.add({ kind: 'reasoning', text: 'over' })).toBeNull();
    expect(c.steps).toHaveLength(THOUGHT_MAX_STEPS);
  });
});
