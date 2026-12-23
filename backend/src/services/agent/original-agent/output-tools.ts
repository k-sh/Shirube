import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { sanitizeFileName } from '../../file-store.service';
import { ArgError, ToolError, type OriginalAgentTool, type ToolContext } from './tools';

/** 1 ファイルの最大のサイズ(バイト) */
export const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;
/** 1 回の回答で作れるファイルの最大の数 */
export const MAX_OUTPUT_FILES = 10;
/** `create_excel` のシート・行・セルの上限 */
export const MAX_SHEETS = 10;
export const MAX_ROWS = 10_000;
export const MAX_CELL_CHARS = 5_000;
/** `write_file` で書ける拡張子 */
const TEXT_EXTS = ['.md', '.csv', '.json', '.txt'];

/**
 * 出力のファイル名を検査して整える(サブディレクトリ・`..`・隠しファイル・許されない拡張子は拒否)。
 *
 * @param raw - モデルが指定した名前
 * @param exts - 許す拡張子
 * @returns 整えた名前
 * @throws ToolError 使えない名前のとき
 */
function checkName(raw: unknown, exts: string[]): string {
  if (typeof raw !== 'string' || raw === '') throw new ArgError('引数 name が必要です');
  if (/[\\/\0]/.test(raw) || raw.startsWith('.') || raw.includes('..')) throw new ToolError('ファイル名にディレクトリ・隠しファイルは指定できません');
  const name = sanitizeFileName(raw);
  if (!exts.includes(path.extname(name).toLowerCase())) throw new ToolError(`拡張子は ${exts.join('・')} のどれかにしてください`);
  return name;
}

/**
 * 同じ名前がすでにあれば連番を付けて、使える名前にする(上書きしない)。
 *
 * @param dir - 出力先
 * @param name - 希望の名前
 * @returns 使える名前
 * @throws ToolError 1 回の回答で作れる数を超えるとき
 */
function freeName(dir: string, name: string): string {
  if (fs.readdirSync(dir).length >= MAX_OUTPUT_FILES) throw new ToolError(`1 回の回答で作れるファイルは ${MAX_OUTPUT_FILES} 個までです`);
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let out = name;
  for (let i = 2; fs.existsSync(path.join(dir, out)); i++) out = `${stem}_${i}${ext}`;
  return out;
}

/**
 * 出力先にファイルを書く。
 *
 * @param ctx - 実行の場所
 * @param name - 検査済みの名前
 * @param data - 内容
 * @returns モデルに返す文
 * @throws ToolError 大きすぎるとき
 */
function save(ctx: ToolContext, name: string, data: string | Buffer): string {
  const size = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
  if (size > MAX_OUTPUT_BYTES) throw new ToolError(`ファイルが大きすぎます(上限 ${MAX_OUTPUT_BYTES / 1024 / 1024} MB)`);
  fs.mkdirSync(ctx.outputDir, { recursive: true });
  const final = freeName(ctx.outputDir, name);
  fs.writeFileSync(path.join(ctx.outputDir, final), data, { flag: 'wx' });
  return `作成しました: ${final}(${size} バイト)。回答では、このファイルを作成したことを伝えてください`;
}

const writeFile: OriginalAgentTool = {
  def: {
    type: 'function',
    function: {
      name: 'write_file',
      description: `テキストファイル(${TEXT_EXTS.join('・')})を作成し、回答に添付する。同じ名前があれば連番を付ける`,
      parameters: {
        type: 'object',
        properties: { name: { type: 'string', description: 'ファイル名(ディレクトリは指定できない)' }, content: { type: 'string', description: '内容' } },
        required: ['name', 'content'],
      },
    },
  },
  async run(args, ctx) {
    const name = checkName(args['name'], TEXT_EXTS);
    if (typeof args['content'] !== 'string') throw new ArgError('引数 content は文字列で指定してください');
    return save(ctx, name, args['content']);
  },
};

const createExcel: OriginalAgentTool = {
  def: {
    type: 'function',
    function: {
      name: 'create_excel',
      description: `Excel ファイル(.xlsx)を作成し、回答に添付する(シートは最大 ${MAX_SHEETS}、行は最大 ${MAX_ROWS})`,
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'ファイル名(.xlsx)' },
          sheets: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } } },
              required: ['name', 'rows'],
            },
          },
        },
        required: ['name', 'sheets'],
      },
    },
  },
  async run(args, ctx) {
    const raw = typeof args['name'] === 'string' && path.extname(args['name']) === '' ? `${args['name']}.xlsx` : args['name'];
    const name = checkName(raw, ['.xlsx']);
    const sheets = args['sheets'];
    if (!Array.isArray(sheets) || sheets.length === 0) throw new ArgError('引数 sheets は 1 つ以上のシートの配列で指定してください');
    if (sheets.length > MAX_SHEETS) throw new ToolError(`シートは ${MAX_SHEETS} 個までです`);
    const wb = new ExcelJS.Workbook();
    const used = new Set<string>();
    sheets.forEach((sh: unknown, i) => {
      const s = (sh ?? {}) as { name?: unknown; rows?: unknown };
      if (!Array.isArray(s.rows)) throw new ArgError(`sheets[${i}].rows は行の配列で指定してください`);
      if (s.rows.length > MAX_ROWS) throw new ToolError(`行は 1 シートあたり ${MAX_ROWS} 行までです`);
      let title =
        (typeof s.name === 'string' ? s.name : '')
          .replace(/[[\]:*?/\\]/g, '_')
          .trim()
          .slice(0, 31) || `Sheet${i + 1}`;
      for (let n = 2; used.has(title.toLowerCase()); n++) title = `${title.slice(0, 28)}_${n}`;
      used.add(title.toLowerCase());
      const ws = wb.addWorksheet(title);
      for (const row of s.rows as unknown[]) {
        if (!Array.isArray(row)) throw new ArgError(`sheets[${i}].rows の各行は配列で指定してください`);
        // セルは文字列として書く(= で始まる値を数式にしない)
        ws.addRow(
          row.map((c) => {
            const t = String(c ?? '');
            if (t.length > MAX_CELL_CHARS) throw new ToolError(`セルは ${MAX_CELL_CHARS} 文字までです`);
            return t;
          }),
        );
      }
    });
    return save(ctx, name, Buffer.from(await wb.xlsx.writeBuffer()));
  },
};

/**
 * ファイル出力のツール(設定「ファイル出力」が有効なときだけ使う)。
 *
 * @returns ツールの一覧
 */
export function outputTools(): OriginalAgentTool[] {
  return [writeFile, createExcel];
}
