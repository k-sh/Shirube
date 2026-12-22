import fs from 'node:fs';
import path from 'node:path';

/**
 * Codex が呼び出したサブエージェントの記録。`codex exec --json` の出力には呼び出した名前がないため、
 * `SubagentStart` フックでファイルへ 1 行ずつ追記して、終了後に読む。
 *
 * フックはサンドボックスの外で動くため、AI が書き換えられる場所に実行するものを置かない。
 * 処理はフックの設定(`.codex/hooks.json`。サンドボックスでは読み取り専用)の中に書き、記録は実行ディレクトリの外に置く。
 */
const MAX_LOG_BYTES = 1024 * 1024;

/** 標準入力の JSON(フックの入力)から名前と ID を取り、引数のファイルへ 1 行で追記する(二重引用符・`$` を使わない) */
const RECORD_CODE =
  "let s='';process.stdin.on('data',(d)=>(s+=d)).on('end',()=>{const e=JSON.parse(s);require('fs').appendFileSync(process.argv[1],JSON.stringify({id:e.agent_id,name:e.agent_type})+String.fromCharCode(10))})";

/**
 * 記録のファイル。実行ディレクトリの隣に置く(実行ディレクトリの中と違い、サンドボックスから書けない)。
 *
 * @param runDir - 実行ディレクトリ
 * @returns ファイルのパス
 */
export function subagentLogPath(runDir: string): string {
  return `${path.resolve(runDir)}.subagents.jsonl`;
}

/**
 * 呼び出しを記録するフックの設定。
 *
 * @param runDir - 実行ディレクトリ
 * @returns フックの JSON(ほかのフックとまとめる)
 */
export function subagentRecorder(runDir: string): string {
  const command = `"${process.execPath}" -e "${RECORD_CODE}" "${subagentLogPath(runDir)}"`;
  return JSON.stringify({ hooks: { SubagentStart: [{ hooks: [{ type: 'command', command }] }] } });
}

/**
 * 記録を読んで消す。通常のファイルでないもの・大きすぎるものは読まない。
 *
 * @param runDir - 実行ディレクトリ
 * @returns 呼び出し(記録がない・読めないときは空。読めない行は除く)
 */
export function takeSubagentLog(runDir: string): Array<{ id: string; name: string }> {
  const file = subagentLogPath(runDir);
  let text: string;
  try {
    const stat = fs.lstatSync(file);
    text = stat.isFile() && stat.size <= MAX_LOG_BYTES ? fs.readFileSync(file, 'utf8') : '';
    fs.rmSync(file, { recursive: true, force: true });
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    try {
      const v = JSON.parse(line) as { id?: unknown; name?: unknown };
      return typeof v.id === 'string' && typeof v.name === 'string' ? [{ id: v.id, name: v.name }] : [];
    } catch {
      return [];
    }
  });
}
