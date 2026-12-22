import fs from 'node:fs';
import path from 'node:path';

/**
 * Codex が呼び出したサブエージェントの記録。`codex exec --json` の出力には呼び出した名前がないため、
 * `SubagentStart` フックで、実行ディレクトリのファイルへ 1 行ずつ追記して、終了後に読む。
 */
export const SUBAGENT_LOG = '.shirube-subagents.jsonl';
const SCRIPT = '.shirube-subagent-hook.cjs';

/** 標準入力の JSON(フックの入力)から名前と ID を取り、隣のファイルへ 1 行で追記する */
const SCRIPT_BODY = `const fs = require('node:fs');
const path = require('node:path');
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  const e = JSON.parse(input);
  fs.appendFileSync(path.join(__dirname, ${JSON.stringify(SUBAGENT_LOG)}), JSON.stringify({ id: e.agent_id, name: e.agent_type }) + '\\n');
});
`;

/**
 * 記録するスクリプトを実行ディレクトリに置き、それを呼ぶフックの設定を返す。
 *
 * @param runDir - 実行ディレクトリ
 * @returns フックの JSON(ほかのフックとまとめる)
 */
export function subagentRecorder(runDir: string): string {
  const script = path.resolve(runDir, SCRIPT);
  fs.writeFileSync(script, SCRIPT_BODY);
  const command = `"${process.execPath}" "${script}"`;
  return JSON.stringify({ hooks: { SubagentStart: [{ hooks: [{ type: 'command', command }] }] } });
}

/**
 * 記録を読む。
 *
 * @param runDir - 実行ディレクトリ
 * @returns 呼び出し(記録がなければ空。読めない行は除く)
 */
export function readSubagentLog(runDir: string): Array<{ id: string; name: string }> {
  const file = path.join(runDir, SUBAGENT_LOG);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        const v = JSON.parse(line) as { id?: unknown; name?: unknown };
        return typeof v.id === 'string' && typeof v.name === 'string' ? [{ id: v.id, name: v.name }] : [];
      } catch {
        return [];
      }
    });
}
