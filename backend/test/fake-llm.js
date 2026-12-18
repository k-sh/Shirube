// 3 つの API 形式を話す模擬 LLM(契約テスト用。`start(port)` で起動する)。ツールの結果がまだ来ていなければシェルを呼び、結果が来たら本文を返す
const http = require('http');
const sse = (res, events) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(e);
  res.end();
};
function start(port = 0) {
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
      const url = req.url.split('?')[0];
      let j = {};
      try {
        j = JSON.parse(b);
      } catch {
        // 本文がない要求(GET など)
      }
      if (req.method === 'GET') {
        res.writeHead(404);
        return res.end('{}');
      }
      if (url === '/v1/chat/completions') {
        const hasTool = (j.tools || []).length > 0,
          done = (j.messages || []).some((m) => m.role === 'tool');
        const ch = (delta, fin) =>
          `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', model: j.model, choices: [{ index: 0, delta, finish_reason: fin || null }] })}\n\n`;
        if (hasTool && !done) {
          const name = (j.tools.find((t) => /bash/i.test(t.function.name)) || j.tools[0]).function.name;
          return sse(res, [
            ch({ role: 'assistant', content: '' }),
            ch({
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: { name, arguments: JSON.stringify({ command: 'cat skills/knowledge-search/SKILL.md; echo hello', description: 'read skill' }) },
                },
              ],
            }),
            ch({}, 'tool_calls'),
            'data: [DONE]\n\n',
          ]);
        }
        return sse(res, [ch({ role: 'assistant', content: '' }), ch({ content: '回答です。' }), ch({}, 'stop'), 'data: [DONE]\n\n']);
      }
      if (url === '/v1/messages') {
        const done = JSON.stringify(j.messages || []).includes('tool_result'),
          hasTool = (j.tools || []).length > 0;
        const ev = (t, d) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`;
        const head = ev('message_start', {
          message: {
            id: 'm1',
            type: 'message',
            role: 'assistant',
            model: j.model,
            content: [],
            stop_reason: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          },
        });
        if (hasTool && !done) {
          const name = (j.tools.find((t) => t.name === 'Bash') || j.tools[0]).name;
          return sse(res, [
            head,
            ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
            ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'スキルを読みます。' } }),
            ev('content_block_stop', { index: 0 }),
            ev('content_block_start', { index: 1, content_block: { type: 'tool_use', id: 'tu1', name, input: {} } }),
            ev('content_block_delta', {
              index: 1,
              delta: {
                type: 'input_json_delta',
                partial_json: JSON.stringify({ command: 'cat .claude/skills/knowledge-search/SKILL.md; echo hello', description: 'read skill' }),
              },
            }),
            ev('content_block_stop', { index: 1 }),
            ev('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } }),
            ev('message_stop', {}),
          ]);
        }
        return sse(res, [
          head,
          ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
          ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '回答です。' } }),
          ev('content_block_stop', { index: 0 }),
          ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }),
          ev('message_stop', {}),
        ]);
      }
      if (/^\/v1beta\/models\/.+:streamGenerateContent$/.test(url) || /:generateContent$/.test(url)) {
        const done = JSON.stringify(j.contents || []).includes('functionResponse'),
          decl = ((j.tools || [])[0] || {}).functionDeclarations || [];
        const out = (parts, fin) =>
          `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: fin }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } })}\n\n`;
        if (decl.length && !done) {
          const name = (decl.find((d) => /shell/.test(d.name)) || decl[0]).name;
          return sse(res, [
            out([{ functionCall: { name, args: { command: 'cat .gemini/skills/knowledge-search/SKILL.md; echo hello', description: 'read skill' } } }], 'STOP'),
          ]);
        }
        return sse(res, [out([{ text: '回答です。' }], 'STOP')]);
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'not found ' + url } }));
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };
