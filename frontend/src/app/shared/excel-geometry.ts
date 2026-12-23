import type { PathSegment, SheetShape } from '../core/models';

/** 図形を描く 1 本の道筋 */
export interface ShapePath {
  d: string;
  fill: boolean;
  stroke: boolean;
}

export interface Geometry {
  paths: ShapePath[];
  /** 始点・終点の矢じり(polygon の points) */
  start: string | null;
  end: string | null;
}

type Point = [number, number];

const round = (v: number): number => Math.round(v * 10) / 10;
const at = ([x, y]: Point): string => `${round(x)} ${round(y)}`;
const polygon = (list: Point[]): string => `M${list.map(at).join('L')}Z`;
const open = (list: Point[]): string => `M${list.map(at).join('L')}`;
const ellipse = (w: number, h: number): string =>
  `M0 ${round(h / 2)}A${round(w / 2)} ${round(h / 2)} 0 1 1 ${round(w)} ${round(h / 2)}A${round(w / 2)} ${round(h / 2)} 0 1 1 0 ${round(h / 2)}Z`;

/**
 * 星の道筋を作る。外側の頂点が枠いっぱいになるようにする。
 *
 * @param points - 角の数
 * @param inner - 内側の半径の比率
 * @param w - 幅
 * @param h - 高さ
 * @returns 道筋
 */
function star(points: number, inner: number, w: number, h: number): string {
  const corners = Array.from({ length: points * 2 }, (_, i): Point => {
    const angle = (i * Math.PI) / points;
    const r = i % 2 ? inner : 1;
    return [r * Math.sin(angle), -r * Math.cos(angle)];
  });
  const outer = corners.filter((_, i) => !(i % 2));
  const [xs, ys] = [outer.map((p) => p[0]), outer.map((p) => p[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return polygon(corners.map(([x, y]) => [((x - left) / (right - left)) * w, ((y - top) / (bottom - top)) * h]));
}

/** 星の内側の頂点の位置の既定値(角の数 → 調整値) */
const STAR_ADJ: Record<number, number> = { 4: 12500, 5: 19098, 6: 28868, 7: 34601, 8: 37500, 10: 42533 };

/**
 * フローチャートの図形の道筋を作る。
 *
 * @param name - 'flowChart' を除いた名前
 * @param w - 幅
 * @param h - 高さ
 * @returns 塗る形と、上に重ねる線
 */
function flowChart(name: string, w: number, h: number): Array<{ d: string; fill?: false; stroke?: false }> {
  const [cx, cy] = [w / 2, h / 2];
  const rect = polygon([
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ]);
  const circle = { d: ellipse(w, h) };
  const inside = (x1: number, y1: number, x2: number, y2: number) => ({
    d: open([
      [x1, y1],
      [x2, y2],
    ]),
    fill: false as const,
  });
  const r = `${round(w / 2)} ${round(h / 2)}`;
  // 下の辺が波の形(書類)
  const document = (x: number, y: number, width: number, height: number): string =>
    `M${at([x, y])}H${round(x + width)}V${round(y + height * 0.83)}C${at([x + width / 2, y + height * 0.83])} ${at([x + width / 2, y + height * 1.07])} ${at([x, y + height * 0.93])}Z`;
  switch (name) {
    case 'InputOutput':
      return [
        {
          d: polygon([
            [w / 5, 0],
            [w, 0],
            [(w * 4) / 5, h],
            [0, h],
          ]),
        },
      ];
    case 'PredefinedProcess':
      return [{ d: rect }, inside(w / 8, 0, w / 8, h), inside((w * 7) / 8, 0, (w * 7) / 8, h)];
    case 'InternalStorage':
      return [{ d: rect }, inside(w / 8, 0, w / 8, h), inside(0, h / 8, w, h / 8)];
    case 'Document':
      return [{ d: document(0, 0, w, h) }];
    case 'Multidocument':
      return [2, 1, 0].map((i) => ({ d: document((i * w) / 14, ((2 - i) * h) / 12, (w * 6) / 7, (h * 5) / 6) }));
    case 'Terminator': {
      const rx = Math.min(w / 2, h / 2);
      return [
        {
          d: `M${at([rx, 0])}H${round(w - rx)}A${round(rx)} ${round(h / 2)} 0 0 1 ${at([w - rx, h])}H${round(rx)}A${round(rx)} ${round(h / 2)} 0 0 1 ${at([rx, 0])}Z`,
        },
      ];
    }
    case 'Preparation':
      return [
        {
          d: polygon([
            [0, cy],
            [w / 5, 0],
            [(w * 4) / 5, 0],
            [w, cy],
            [(w * 4) / 5, h],
            [w / 5, h],
          ]),
        },
      ];
    case 'ManualInput':
      return [
        {
          d: polygon([
            [0, h / 5],
            [w, 0],
            [w, h],
            [0, h],
          ]),
        },
      ];
    case 'ManualOperation':
      return [
        {
          d: polygon([
            [0, 0],
            [w, 0],
            [(w * 4) / 5, h],
            [w / 5, h],
          ]),
        },
      ];
    case 'OffpageConnector':
      return [
        {
          d: polygon([
            [0, 0],
            [w, 0],
            [w, (h * 4) / 5],
            [cx, h],
            [0, (h * 4) / 5],
          ]),
        },
      ];
    case 'PunchedCard':
      return [
        {
          d: polygon([
            [0, h / 5],
            [w / 5, 0],
            [w, 0],
            [w, h],
            [0, h],
          ]),
        },
      ];
    case 'PunchedTape':
      return [
        {
          d: `M${at([0, h / 10])}C${at([w / 4, h * 0.23])} ${at([w / 4, h * 0.23])} ${at([cx, h / 10])}C${at([w * 0.75, -h * 0.03])} ${at([w * 0.75, -h * 0.03])} ${at([w, h / 10])}V${round(h * 0.9)}C${at([w * 0.75, h * 0.77])} ${at([w * 0.75, h * 0.77])} ${at([cx, h * 0.9])}C${at([w / 4, h * 1.03])} ${at([w / 4, h * 1.03])} ${at([0, h * 0.9])}Z`,
        },
      ];
    case 'SummingJunction': {
      const [dx, dy] = [cx * Math.SQRT1_2, cy * Math.SQRT1_2];
      return [circle, inside(cx - dx, cy - dy, cx + dx, cy + dy), inside(cx + dx, cy - dy, cx - dx, cy + dy)];
    }
    case 'Or':
      return [circle, inside(cx, 0, cx, h), inside(0, cy, w, cy)];
    case 'Collate':
      return [
        {
          d: polygon([
            [0, 0],
            [w, 0],
            [0, h],
            [w, h],
          ]),
        },
      ];
    case 'Sort':
      return [
        {
          d: polygon([
            [0, cy],
            [cx, 0],
            [w, cy],
            [cx, h],
          ]),
        },
        inside(0, cy, w, cy),
      ];
    case 'Extract':
      return [
        {
          d: polygon([
            [cx, 0],
            [w, h],
            [0, h],
          ]),
        },
      ];
    case 'Merge':
      return [
        {
          d: polygon([
            [0, 0],
            [w, 0],
            [cx, h],
          ]),
        },
      ];
    case 'OfflineStorage':
      return [
        {
          d: polygon([
            [0, 0],
            [w, 0],
            [cx, h],
          ]),
        },
        inside(w * 0.3, h * 0.8, w * 0.7, h * 0.8),
      ];
    case 'OnlineStorage':
      return [
        {
          d: `M${at([w / 6, 0])}H${round(w)}A${round(w / 6)} ${round(cy)} 0 0 0 ${at([w, h])}H${round(w / 6)}A${round(w / 6)} ${round(cy)} 0 0 1 ${at([w / 6, 0])}Z`,
        },
      ];
    case 'Delay':
      return [{ d: `M0 0H${round(cx)}A${r} 0 0 1 ${at([cx, h])}H0Z` }];
    case 'MagneticTape':
      return [{ d: `M${at([cx, h])}A${r} 0 1 1 ${at([cx + cx * Math.SQRT1_2, cy + cy * Math.SQRT1_2])}H${round(w)}V${round(h)}Z` }];
    case 'MagneticDisk': {
      const ry = h / 6;
      const lid = `${round(cx)} ${round(ry)}`;
      return [
        { d: `M${at([0, ry])}A${lid} 0 0 1 ${at([w, ry])}V${round(h - ry)}A${lid} 0 0 1 ${at([0, h - ry])}Z` },
        { d: `M${at([w, ry])}A${lid} 0 0 1 ${at([0, ry])}`, fill: false },
      ];
    }
    case 'MagneticDrum': {
      const rx = w / 6;
      const lid = `${round(rx)} ${round(cy)}`;
      return [
        { d: `M${at([rx, 0])}H${round(w - rx)}A${lid} 0 0 1 ${at([w - rx, h])}H${round(rx)}A${lid} 0 0 1 ${at([rx, 0])}Z` },
        { d: `M${at([w - rx, 0])}A${lid} 0 0 0 ${at([w - rx, h])}`, fill: false },
      ];
    }
    case 'Display':
      return [{ d: `M${at([0, cy])}L${at([w / 6, 0])}H${round((w * 5) / 6)}A${round(w / 6)} ${round(cy)} 0 0 1 ${at([(w * 5) / 6, h])}H${round(w / 6)}Z` }];
    default:
      return [{ d: rect }];
  }
}

/**
 * コネクタの道筋を、左上から右下へ向かう命令の並びにする(反転の前)。
 *
 * @param name - 図形の名前
 * @param adj - 調整値(10 万分の 1)
 * @param w - 幅
 * @param h - 高さ
 * @returns 命令の並び(座標は px)
 */
function connector(name: string, adj: Record<string, number>, w: number, h: number): PathSegment[] {
  const ratio = (key: string): number => (adj[key] ?? 50000) / 100000;
  const n = Number(name.slice(-1));
  const x1 = n === 2 ? w : w * ratio('adj1');
  const y2 = h * ratio('adj2');
  const x3 = w * ratio('adj3');
  const corners: Record<number, Point[]> = {
    2: [
      [0, 0],
      [w, 0],
      [w, h],
    ],
    3: [
      [0, 0],
      [x1, 0],
      [x1, h],
      [w, h],
    ],
    4: [
      [0, 0],
      [x1, 0],
      [x1, y2],
      [w, y2],
      [w, h],
    ],
    5: [
      [0, 0],
      [x1, 0],
      [x1, y2],
      [x3, y2],
      [x3, h],
      [w, h],
    ],
  };
  const list = corners[n];
  const move: PathSegment = ['M', 0, 0];
  if (name.startsWith('bent')) return [move, ...list.slice(1).map(([x, y]): PathSegment => ['L', x, y])];
  if (n === 2) return [move, ['C', w / 2, 0, w, h / 2, w, h]];
  if (n === 3) return [move, ['C', x1 / 2, 0, x1, h / 4, x1, h / 2], ['C', x1, (h * 3) / 4, (w + x1) / 2, h, w, h]];
  // 4・5 は、折れ線の角を丸めた形にする(辺の中点を通る 2 次曲線)
  const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const curves = list.slice(1, -1).map((corner, i): PathSegment => {
    const to = i === list.length - 3 ? list[list.length - 1] : middle(corner, list[i + 2]);
    return ['Q', corner[0], corner[1], to[0], to[1]];
  });
  return [move, ...curves];
}

const points = (segment: PathSegment): Point[] => {
  const values = segment.slice(1) as number[];
  return Array.from({ length: values.length / 2 }, (_, i) => [values[i * 2], values[i * 2 + 1]]);
};

/**
 * 矢じりの三角形を作る。
 *
 * @param list - 先端から近い順の点(先端を含む)
 * @param size - 矢じりの長さ
 * @returns polygon の points。向きが決まらなければ null
 */
function head(list: Point[], size: number): string | null {
  const [tip, ...rest] = list;
  const from = rest.find((p) => Math.hypot(p[0] - tip[0], p[1] - tip[1]) > 0.1);
  if (!from) return null;
  const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  return [tip, ...[-0.45, 0.45].map((d): Point => [tip[0] - size * Math.cos(angle + d), tip[1] - size * Math.sin(angle + d)])]
    .map((p) => p.map(round).join(','))
    .join(' ');
}

/**
 * 図形の道筋と矢じりを作る(直線・コネクタ・星・フローチャート・フリーフォーム)。
 *
 * @param shape - 図形
 * @returns 道筋。このやり方で描かない図形は null
 */
export function geometry(shape: SheetShape): Geometry | null {
  const { kind, preset = '', width: w, height: h } = shape;
  const flip = ([x, y]: Point): Point => [shape.flipH ? w - x : x, shape.flipV ? h - y : y];
  const size = 6 + (shape.lineWidth ?? 1) * 2;
  const command = (segment: PathSegment, map: (p: Point) => Point): string =>
    `${segment[0]}${points(segment)
      .map((p) => at(map(p)))
      .join(' ')}`;
  const stroked = (segments: PathSegment[], map: (p: Point) => Point): Pick<Geometry, 'start' | 'end'> => {
    const all = segments.flatMap(points).map(map);
    return { start: shape.headArrow ? head(all, size) : null, end: shape.tailArrow ? head([...all].reverse(), size) : null };
  };
  const line: PathSegment[] | null =
    kind === 'line'
      ? [
          ['M', 0, 0],
          ['L', w, h],
        ]
      : preset.includes('Connector') && !preset.startsWith('flowChart')
        ? connector(preset, shape.adj ?? {}, w, h)
        : null;
  if (line) return { paths: [{ d: line.map((s) => command(s, flip)).join(''), fill: false, stroke: true }], ...stroked(line, flip) };
  if (kind === 'freeform') {
    const scale = ([x, y]: Point): Point => flip([x * w, y * h]);
    const paths = shape.paths ?? [];
    // 矢じりは、閉じていない道筋の端に付ける
    const opened = paths.find((p) => p.segments.every((s) => s[0] !== 'Z'));
    return {
      paths: paths.map((p) => ({ d: p.segments.map((s) => command(s, scale)).join(''), fill: !p.noFill, stroke: !p.noStroke })),
      ...(opened ? stroked(opened.segments, scale) : { start: null, end: null }),
    };
  }
  if (kind !== 'preset') return null;
  const count = /^star(\d+)$/.exec(preset)?.[1];
  const list: Array<{ d: string; fill?: false; stroke?: false }> = count
    ? [{ d: star(Number(count), Math.min(1, (shape.adj?.['adj'] ?? STAR_ADJ[Number(count)] ?? 37500) / 50000), w, h) }]
    : flowChart(preset.slice('flowChart'.length), w, h);
  return { paths: list.map((p) => ({ d: p.d, fill: p.fill ?? true, stroke: p.stroke ?? true })), start: null, end: null };
}
