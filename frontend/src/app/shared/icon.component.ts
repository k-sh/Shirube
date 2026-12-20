import { Component, ElementRef, effect, inject, input, ViewEncapsulation } from '@angular/core';
import {
  ArrowUp,
  BookOpenText,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleX,
  Copy,
  Download,
  File,
  FileCode,
  FileType,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  Info,
  ListPlus,
  FolderOpen,
  LogOut,
  Paperclip,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Signpost,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TriangleAlert,
  X,
  type IconNode,
} from 'lucide';

/** 画面で使う線のアイコン(Lucide、ISC ライセンス。使い分けは DESIGN.md の「アイコン」を参照) */
export const ICONS = {
  'arrow-up': ArrowUp,
  brain: Brain,
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'circle-x': CircleX,
  copy: Copy,
  download: Download,
  file: File,
  'file-code': FileCode,
  'file-type': FileType,
  'book-open-text': BookOpenText,
  presentation: Presentation,
  'file-image': FileImage,
  'file-spreadsheet': FileSpreadsheet,
  'file-text': FileText,
  folder: Folder,
  'folder-open': FolderOpen,
  info: Info,
  'list-plus': ListPlus,
  'log-out': LogOut,
  paperclip: Paperclip,
  'panel-left-close': PanelLeftClose,
  'panel-left-open': PanelLeftOpen,
  pencil: Pencil,
  pin: Pin,
  'pin-off': PinOff,
  plus: Plus,
  refresh: RefreshCw,
  search: Search,
  signpost: Signpost,
  terminal: Terminal,
  'thumbs-down': ThumbsDown,
  'thumbs-up': ThumbsUp,
  trash: Trash2,
  warning: TriangleAlert,
  x: X,
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * アイコンの SVG 要素を作る(線幅 1.5px、色は文字色を継承)。
 *
 * @param doc - 要素を作る文書
 * @param node - アイコンの図形の定義
 * @param size - 幅と高さ(px)
 * @returns アイコンの SVG 要素
 */
export function createIconSvg(doc: Document, node: IconNode, size: number): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  const attrs: Record<string, string> = {
    width: String(size),
    height: String(size),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    focusable: 'false',
  };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  for (const [tag, childAttrs] of node) {
    const child = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(childAttrs)) child.setAttribute(k, String(v));
    svg.appendChild(child);
  }
  return svg;
}

/**
 * 装飾用のアイコン。読み上げは周りの文言かボタンの aria-label に任せる(aria-hidden)。
 * SVG は DOM API で組み立てる(innerHTML を使わない)。
 */
@Component({
  selector: 'app-icon',
  templateUrl: './icon.component.html',
  styleUrl: './icon.component.css',
  encapsulation: ViewEncapsulation.None,
  host: { class: 'icon', 'aria-hidden': 'true' },
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly size = input(16);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    effect(() => {
      const el = this.host.nativeElement;
      el.replaceChildren(createIconSvg(el.ownerDocument, ICONS[this.name()], this.size()));
    });
  }
}
