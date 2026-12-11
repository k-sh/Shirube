import { readSse } from './sse';

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      chunks.forEach((ch) => c.enqueue(enc.encode(ch)));
      c.close();
    },
  });
}

describe('readSse', () => {
  it('チャンク境界をまたぐイベントを復元する', async () => {
    const events: Array<[string, unknown]> = [];
    await readSse(stream(['event: a\nda', 'ta: {"x":1}\n\n', ': comment\n\n', 'data: {"y":2}\n\nevent: last\ndata: {"z":3}']), (e, d) =>
      events.push([e, d]),
    );
    expect(events).toEqual([
      ['a', { x: 1 }],
      ['message', { y: 2 }],
      ['last', { z: 3 }],
    ]);
  });

  it('末尾が空白のみなら何もしない', async () => {
    const cb = vi.fn();
    await readSse(stream(['data: {"a":1}\n\n', '  ']), cb);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
