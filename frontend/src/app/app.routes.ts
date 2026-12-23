import type { Routes, UrlMatchResult, UrlSegment } from '@angular/router';
import { adminGuard, authGuard } from './core/guards';

export function chatMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments[0]?.path !== 'chat' || segments.length > 2) return null;
  return { consumed: segments, posParams: segments[1] ? { id: segments[1] } : {} };
}

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'chat' },
  { path: 'login', loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage), title: 'ログイン' },
  // /chat と /chat/:id を 1 つのルートにし、セッション切替時にコンポーネントを再利用する
  { matcher: chatMatcher, canActivate: [authGuard], loadComponent: () => import('./pages/chat/chat.page').then((m) => m.ChatPage), title: 'チャット' },
  {
    path: 'knowledge',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/knowledge/knowledge.page').then((m) => m.KnowledgePage),
    title: 'ナレッジ',
  },
  { path: 'admin', canActivate: [authGuard, adminGuard], loadComponent: () => import('./pages/admin/admin.page').then((m) => m.AdminPage), title: '管理' },
  { path: 'help/:id', canActivate: [authGuard, adminGuard], loadComponent: () => import('./pages/help/help.page').then((m) => m.HelpPage), title: 'ガイド' },
  { path: 'account', canActivate: [authGuard], loadComponent: () => import('./pages/account/account.page').then((m) => m.AccountPage), title: 'アカウント' },
  { path: '**', redirectTo: 'chat' },
];
