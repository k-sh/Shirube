import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { KnowledgeFile, KnowledgeRoot, TreeEntry } from './models';

@Injectable({ providedIn: 'root' })
export class KnowledgeService {
  private readonly http = inject(HttpClient);

  async tree(path = ''): Promise<TreeEntry[]> {
    const params = new HttpParams().set('path', path);
    return (await firstValueFrom(this.http.get<{ entries: TreeEntry[] }>('/api/knowledge/tree', { params }))).entries;
  }

  async file(root: KnowledgeRoot, path: string): Promise<KnowledgeFile> {
    const params = new HttpParams().set('root', root).set('path', path);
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
