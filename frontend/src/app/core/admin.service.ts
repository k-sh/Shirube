import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { STRICT_CODEC } from './knowledge.service';
import type { AppSettings, AuditLog, Role, Skill, SystemInfo, User } from './models';

@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);

  async users(): Promise<User[]> {
    return (await firstValueFrom(this.http.get<{ users: User[] }>('/api/admin/users'))).users;
  }
  async createUser(body: { username: string; displayName: string; password: string; role: Role }): Promise<User> {
    return (await firstValueFrom(this.http.post<{ user: User }>('/api/admin/users', body))).user;
  }
  async updateUser(id: number, patch: { displayName?: string; role?: Role; isActive?: boolean }): Promise<User> {
    return (await firstValueFrom(this.http.patch<{ user: User }>(`/api/admin/users/${id}`, patch))).user;
  }
  async resetPassword(id: number, password: string): Promise<void> {
    await firstValueFrom(this.http.post(`/api/admin/users/${id}/password`, { password }));
  }
  async deleteUser(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/users/${id}`));
  }

  async settings(): Promise<{ settings: AppSettings; allowMockAgent: boolean }> {
    return firstValueFrom(this.http.get<{ settings: AppSettings; allowMockAgent: boolean }>('/api/admin/settings'));
  }
  async saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return (await firstValueFrom(this.http.put<{ settings: AppSettings }>('/api/admin/settings', patch))).settings;
  }
  async testConnection(target: 'llm' | 'embedding' | 'summary'): Promise<{ ok: boolean; message: string }> {
    return firstValueFrom(this.http.post<{ ok: boolean; message: string }>('/api/admin/settings/test', { target }));
  }

  async agentsMd(): Promise<string> {
    return (await firstValueFrom(this.http.get<{ content: string }>('/api/admin/agents-md'))).content;
  }
  async saveAgentsMd(content: string): Promise<void> {
    await firstValueFrom(this.http.put('/api/admin/agents-md', { content }));
  }

  async skills(): Promise<Skill[]> {
    return (await firstValueFrom(this.http.get<{ skills: Skill[] }>('/api/admin/skills'))).skills;
  }
  async createSkill(name: string, description: string): Promise<Skill[]> {
    return (await firstValueFrom(this.http.post<{ skills: Skill[] }>('/api/admin/skills', { name, description }))).skills;
  }
  async deleteSkill(name: string): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/admin/skills/${name}`));
  }
  /**
   * スキルが参照するナレッジを設定・解除する。
   *
   * @param name - スキル名
   * @param knowledge - ナレッジの名前。null ならすべてのナレッジ
   * @returns 更新後のスキルの一覧
   */
  async setSkillKnowledge(name: string, knowledge: string | null): Promise<Skill[]> {
    return (await firstValueFrom(this.http.put<{ skills: Skill[] }>(`/api/admin/skills/${name}/knowledge`, { knowledge }))).skills;
  }
  async skillFile(name: string, path: string): Promise<string> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    return (await firstValueFrom(this.http.get<{ content: string }>(`/api/admin/skills/${name}/files`, { params }))).content;
  }
  async saveSkillFile(name: string, path: string, content: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.put(`/api/admin/skills/${name}/files`, { content }, { params }));
  }
  /**
   * SKILL に新しいファイルを空で作る(既にあれば、サーバが 409 で拒否する)。
   *
   * @param name - SKILL の名前
   * @param path - SKILL のディレクトリからの相対パス
   */
  async createSkillFile(name: string, path: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.post(`/api/admin/skills/${name}/files`, {}, { params }));
  }
  async deleteSkillFile(name: string, path: string): Promise<void> {
    const params = new HttpParams({ encoder: STRICT_CODEC }).set('path', path);
    await firstValueFrom(this.http.delete(`/api/admin/skills/${name}/files`, { params }));
  }

  async auditLogs(limit = 200): Promise<AuditLog[]> {
    const params = new HttpParams().set('limit', limit);
    return (await firstValueFrom(this.http.get<{ logs: AuditLog[] }>('/api/admin/audit-logs', { params }))).logs;
  }
  async system(): Promise<SystemInfo> {
    return firstValueFrom(this.http.get<SystemInfo>('/api/admin/system'));
  }
  async cleanup(): Promise<{ files: number; runs: number }> {
    return firstValueFrom(this.http.post<{ files: number; runs: number }>('/api/admin/cleanup', {}));
  }
}
