import { child, type XmlNode } from './ooxml';

/** 描く命令。座標は図形の枠に対する比率(左上が 0、右下が 1) */
export type Segment = ['M' | 'L', number, number] | ['Q', number, number, number, number] | ['C', number, number, number, number, number, number] | ['Z'];

/** フリーフォームの 1 本の道筋 */
export interface FreeformPath {
  segments: Segment[];
  /** 塗らない */
  noFill?: true;
  /** 線を引かない */
  noStroke?: true;
}

/** 1 図形の命令の数の上限 */
export const MAX_SEGMENTS = 2000;

const round = (v: number): number => Math.round(v * 100_000) / 100_000;

/**
 * 楕円の弧を、3 次曲線の並びにする。
 *
 * @param x - 始点
 * @param y - 始点
 * @param rx - 横の半径
 * @param ry - 縦の半径
 * @param start - 始まりの角度(ラジアン)
 * @param sweep - 進む角度(ラジアン)
 * @returns 曲線の制御点と終点の並び
 */
function arc(x: number, y: number, rx: number, ry: number, start: number, sweep: number): number[][] {
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
  const step = sweep / count;
  const k = (4 / 3) * Math.tan(step / 4);
  const cx = x - rx * Math.cos(start);
  const cy = y - ry * Math.sin(start);
  return Array.from({ length: count }, (_, i) => {
    const a = start + step * i;
    const b = a + step;
    return [
      cx + rx * (Math.cos(a) - k * Math.sin(a)),
      cy + ry * (Math.sin(a) + k * Math.cos(a)),
      cx + rx * (Math.cos(b) + k * Math.sin(b)),
      cy + ry * (Math.sin(b) - k * Math.cos(b)),
      cx + rx * Math.cos(b),
      cy + ry * Math.sin(b),
    ];
  });
}

/**
 * 見た目の角度を、楕円の媒介変数の角度にする(周回数は保つ)。
 *
 * @param angle - 見た目の角度(ラジアン)
 * @param rx - 横の半径
 * @param ry - 縦の半径
 * @returns 媒介変数の角度
 */
function parameter(angle: number, rx: number, ry: number): number {
  const t = Math.atan2(rx * Math.sin(angle), ry * Math.cos(angle));
  return angle + Math.atan2(Math.sin(t - angle), Math.cos(t - angle));
}

/**
 * 1 本の道筋を読む。
 *
 * @param path - path の要素
 * @param width - 座標の幅(指定がなければ図形の幅)
 * @param height - 座標の高さ
 * @returns 命令の並び。数値でない座標(計算式の名前)があるか、命令が多すぎれば undefined
 */
function segments(path: XmlNode, width: number, height: number): Segment[] | undefined {
  const out: Segment[] = [];
  let x = 0;
  let y = 0;
  let valid = true;
  const num = (value: string | undefined): number => {
    const n = Number(value);
    if (value === undefined || !Number.isFinite(n)) valid = false;
    return n;
  };
  const ratio = (list: number[]): number[] => list.map((v, i) => round(v / (i % 2 ? height : width)));
  // 途中で切ると別の形になるため、多すぎる道筋は読まない
  if (path.children.length > MAX_SEGMENTS) return undefined;
  for (const command of path.children) {
    const points = command.children.filter((c) => c.name === 'pt').flatMap((p) => [num(p.attrs.x), num(p.attrs.y)]);
    if (command.name === 'close') out.push(['Z']);
    else if (command.name === 'arcTo') {
      const angle = (value: string | undefined): number => ((num(value) / 60000) * Math.PI) / 180;
      const [rx, ry, from, turn] = [num(command.attrs.wR), num(command.attrs.hR), angle(command.attrs.stAng), angle(command.attrs.swAng)];
      if (!valid) return undefined;
      // 1 周を超える分は描かない(細工した角度で、大量の曲線を作らない)
      const sweep = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, turn));
      const start = parameter(from, rx, ry);
      const whole = Math.abs(sweep) >= 2 * Math.PI;
      for (const c of arc(x, y, rx, ry, start, whole ? sweep : parameter(from + sweep, rx, ry) - start)) {
        out.push(['C', ...(ratio(c) as [number, number, number, number, number, number])]);
        [x, y] = c.slice(-2);
      }
    } else {
      const size = { moveTo: 2, lnTo: 2, quadBezTo: 4, cubicBezTo: 6 }[command.name];
      if (!size || points.length !== size) return undefined;
      const letter = { moveTo: 'M', lnTo: 'L', quadBezTo: 'Q', cubicBezTo: 'C' }[command.name];
      out.push([letter, ...ratio(points)] as Segment);
      [x, y] = points.slice(-2);
    }
  }
  return valid ? out : undefined;
}

/**
 * フリーフォーム(custGeom)の道筋を読む。
 *
 * @param geometry - custGeom の要素
 * @param size - 図形の大きさ(EMU)。道筋に座標の大きさがないときに使う
 * @param size.cx - 幅
 * @param size.cy - 高さ
 * @returns 道筋。読めなければ undefined
 */
export function freeform(geometry: XmlNode, size: { cx: number; cy: number }): FreeformPath[] | undefined {
  const out: FreeformPath[] = [];
  let count = 0;
  for (const path of child(geometry, 'pathLst')?.children ?? []) {
    const list = segments(path, Number(path.attrs.w) || size.cx || 1, Number(path.attrs.h) || size.cy || 1);
    if (!list) return undefined;
    count += list.length;
    if (count > MAX_SEGMENTS) return undefined;
    out.push({
      segments: list,
      ...(path.attrs.fill === 'none' ? { noFill: true as const } : {}),
      ...(path.attrs.stroke === '0' || path.attrs.stroke === 'false' ? { noStroke: true as const } : {}),
    });
  }
  return out.length ? out : undefined;
}
