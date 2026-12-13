import { Injectable } from '@angular/core';

interface MermaidApi {
  initialize(config: object): void;
  render(id: string, code: string): Promise<{ svg: string }>;
}

/** 図の配色(画面の配色に合わせる。DESIGN.md の「図(mermaid)」を参照) */
export const MERMAID_THEME = {
  primaryColor: '#FBF2F4',
  primaryBorderColor: '#8C2341',
  primaryTextColor: '#26201E',
  lineColor: '#8A817C',
  secondaryColor: '#F3EFEC',
  tertiaryColor: '#FFFFFF',
  fontFamily: '"Segoe UI Variable Text", "Segoe UI", "Hiragino Sans", "Noto Sans JP", Meiryo, system-ui, sans-serif',
  fontSize: '14px',
};

/** mermaid を遅延ロードして SVG 文字列に変換する */
@Injectable({ providedIn: 'root' })
export class MermaidService {
  private api: Promise<MermaidApi> | undefined;
  private seq = 0;
  /**
   * mermaid を読み込む(テストで差し替えられる)。
   *
   * @returns mermaid
   */
  loader: () => Promise<MermaidApi> = async () => (await import('mermaid')).default as unknown as MermaidApi;

  private load(): Promise<MermaidApi> {
    this.api ??= this.loader().then((m) => {
      // HTML ラベル(foreignObject)はサニタイズで消えるため SVG テキストラベルを使う
      m.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: MERMAID_THEME,
        htmlLabels: false,
        flowchart: { htmlLabels: false },
      });
      return m;
    });
    return this.api;
  }

  async render(code: string): Promise<string> {
    const m = await this.load();
    const { svg } = await m.render(`mermaid-${++this.seq}`, code);
    return svg;
  }
}
