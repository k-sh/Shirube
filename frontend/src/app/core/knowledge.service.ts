import { HttpClient, type HttpParameterCodec, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { KnowledgeFile, KnowledgeRoot, SearchParams, SearchResult, TreeEntry } from './models';

/**
 * すべての予約文字をエンコードする codec。Angular の既定は `+` などをそのまま送り、
 * サーバで空白として解釈されるため、パス・正規表現など任意の文字列を送るクエリで使う
 */
export const STRICT_CODEC: HttpParameterCodec = {
  encodeKey: encodeURIComponent,
  encodeValue: encodeURIComponent,
  decodeKey: decodeURIComponent,
  decodeValue: decodeURIComponent,
};

@Injectable({ providedIn: 'root' })
export class KnowledgeService {
  private readonly http = inject(HttpClient);

  async tree(path = ''): Promise<TreeEntry[]> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    return (await firstValueFrom(this.http.get<{ entries: TreeEntry[] }>('/api/knowledge/tree', { params }))).entries;
  }

  /**
   * ナレッジの検索(knowledge-qa-system 21)。signal を中止すると要求を切断する
   * (サーバは切断を受けて検索を止め、同時実行の枠を空ける)
   */
  async search(p: SearchParams, signal?: AbortSignal): Promise<SearchResult> {
    const flag = (v: boolean): string => (v ? '1' : '0');
    let params = new HttpParams({ encoder: STRICT_CODEC })
      .set('q', p.q)
      .set('mode', p.mode)
      .set('regex', flag(p.regex))
      .set('case', flag(p.caseSensitive))
      .set('dirRegex', flag(p.dirRegex));
    if (p.dir) params = params.set('dir', p.dir);
    return new Promise<SearchResult>((resolve, reject) => {
      const sub = this.http.get<SearchResult>('/api/knowledge/search', { params }).subscribe({ next: resolve, error: reject });
      signal?.addEventListener(
        'abort',
        () => {
          sub.unsubscribe();
          reject(new DOMException('検索を中止しました', 'AbortError'));
        },
        { once: true },
      );
    });
  }

  async file(root: KnowledgeRoot, path: string): Promise<KnowledgeFile> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('root', root).set('path', path);
    return (await firstValueFrom(this.http.get<{ file: KnowledgeFile }>('/api/knowledge/file', { params }))).file;
  }

  /** 元データをバイト列で取得する(Word・PowerPoint の表示用) */
  async rawBuffer(url: string): Promise<ArrayBuffer> {
    return firstValueFrom(this.http.get(url, { responseType: 'arraybuffer' }));
  }

  rawUrl(root: KnowledgeRoot, path: string, download = false): string {
    return `/api/knowledge/raw?root=${root}&path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`;
  }
}
