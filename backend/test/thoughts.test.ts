import { THOUGHT_MAX_CHARS, THOUGHT_MAX_STEPS, ThoughtCollector } from '../src/services/agent/thoughts';

describe('ThoughtCollector', () => {
  it('作業ディレクトリの絶対パスを置き換え、空は捨て、長さを切り詰める', () => {
    const c = new ThoughtCollector('/data/runs/abc/');
    expect(c.add({ kind: 'command', text: ' rg x /data/runs/abc/knowledge/ && ls /data/runs/abc ' })).toEqual({
      kind: 'command',
      text: 'rg x ./knowledge/ && ls .',
    });
    expect(c.add({ kind: 'reasoning', text: '  \n ' })).toBeNull();
    const long = c.add({ kind: 'reasoning', text: 'あ'.repeat(THOUGHT_MAX_CHARS + 5) });
    expect(long?.text).toBe(`${'あ'.repeat(THOUGHT_MAX_CHARS)}…`);
    expect(c.steps).toHaveLength(2);
  });

  it('件数の上限を超えたものは記録しない', () => {
    const c = new ThoughtCollector('/r');
    for (let i = 0; i < THOUGHT_MAX_STEPS; i++) expect(c.add({ kind: 'reasoning', text: `t${i}` })).not.toBeNull();
    expect(c.add({ kind: 'reasoning', text: 'over' })).toBeNull();
    expect(c.steps).toHaveLength(THOUGHT_MAX_STEPS);
  });
});
