import { Injectable } from '@angular/core';

interface MermaidApi {
  initialize(config: object): void;
  render(id: string, code: string): Promise<{ svg: string }>;
}

/** mermaid を遅延ロードして SVG 文字列に変換する */
@Injectable({ providedIn: 'root' })
export class MermaidService {
  private api: Promise<MermaidApi> | undefined;
  private seq = 0;
  /** テストで差し替え可能なローダ */
  loader: () => Promise<MermaidApi> = async () => (await import('mermaid')).default as unknown as MermaidApi;

  private load(): Promise<MermaidApi> {
    this.api ??= this.loader().then((m) => {
      // HTML ラベル(foreignObject)はサニタイズで消えるため SVG テキストラベルを使う
      m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default', htmlLabels: false, flowchart: { htmlLabels: false } });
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
