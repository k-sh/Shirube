import { HttpErrorResponse } from '@angular/common/http';
import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AdminService } from '../../core/admin.service';
import { AuthService } from '../../core/auth.service';
import { ChatService } from '../../core/chat.service';
import type { AgentConfigTree, AgentVersionSummary, KnowledgeBaseInfo, Skill } from '../../core/models';
import { AgentConfigComponent } from './agent-config.component';
import { actionLabel, toLayoutPath, userLabel } from './agent-labels';
import { AgentConfigDraftService } from '../../core/agent-config-draft.service';
import { buildTree, ConfigTreeComponent, filesUnder, type TreeAction } from './config-tree.component';

const skill = (name: string, extra: Partial<Skill> = {}): Skill => ({
  name,
  description: `${name} の説明`,
  files: ['SKILL.md'],
  knowledge: [],
  missingVars: [],
  ...extra,
});

const tree = (extra: Partial<AgentConfigTree> = {}): AgentConfigTree => ({
  layout: 'codex',
  instructions: 'AGENTS.md',
  skillsDir: '.agents/skills',
  files: [
    { path: 'AGENTS.md', skill: null },
    { path: '.agents/skills/faq/SKILL.md', skill: 'faq' },
    { path: '.agents/skills/faq/references/a.md', skill: 'faq' },
    { path: '.agents/skills/faq/references/b.md', skill: 'faq' },
    { path: '.agents/skills/faq/z.md', skill: 'faq' },
    { path: '.agents/skills/api/SKILL.md', skill: 'api' },
  ],
  skills: [skill('faq', { knowledge: [{ name: 'sys1', variable: 'KNOWLEDGE_DIR1' }] }), skill('api', { missingVars: ['KNOWLEDGE_DIR9'] })],
  instructionsMissingVars: [],
  ...extra,
});

const v = (id: number, extra: Partial<AgentVersionSummary> = {}): AgentVersionSummary => ({
  id,
  createdAt: '2026-12-15T01:02:03Z',
  userName: '管理者',
  userDeleted: false,
  action: 'skill_file_saved',
  detail: { name: 'faq', path: 'references/a.md' },
  changes: [{ path: '.agents/skills/faq/references/a.md', kind: 'modified' }],
  latest: false,
  previous: id - 1,
  note: null,
  ...extra,
});

const kb: KnowledgeBaseInfo = {
  index: 1,
  name: 'sys1',
  nameVar: 'KNOWLEDGE_NAME1',
  dir: '/k1',
  dirVar: 'KNOWLEDGE_DIR1',
  originalsDir: null,
  originalsVar: 'ORIGINALS_DIR1',
  placeholder: '{{KNOWLEDGE_DIR1}}',
  workspacePath: 'knowledge/sys1/',
};

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('agent-labels', () => {
  it('保存の場所のパスを構成のパスにする', () => {
    expect(toLayoutPath('codex', 'AGENTS.md')).toBe('AGENTS.md');
    expect(toLayoutPath('claude-code', 'AGENTS.md')).toBe('CLAUDE.md');
    expect(toLayoutPath('copilot', 'skills/a/SKILL.md')).toBe('.github/skills/a/SKILL.md');
    expect(toLayoutPath('claude-code', 'other.md')).toBe('other.md');
  });

  it('操作の文言', () => {
    const l = (action: AgentVersionSummary['action'], detail: AgentVersionSummary['detail'] = null) => actionLabel({ action, detail }, 'CLAUDE.md');
    expect(l('initial')).toBe('最初の版');
    expect(l('external')).toBe('画面の外での変更');
    expect(l('agents_md_saved')).toBe('CLAUDE.md を保存');
    expect(l('skill_created', { name: 'a' })).toBe('SKILL「a」を作成');
    expect(l('skill_deleted', { name: 'a' })).toBe('SKILL「a」を削除');
    expect(l('skill_file_saved', { name: 'a', path: 'r.md' })).toBe('SKILL「a」の r.md を保存');
    expect(l('skill_file_deleted', { name: 'a', path: 'r.md' })).toBe('SKILL「a」の r.md を削除');
    expect(l('renamed', { from: 'x', to: 'y' })).toBe('x を y に名前を変更');
    expect(l('restored', { from: 3 })).toBe('版 3 に戻す');
    expect(l('file_restored', { from: 3, path: 'CLAUDE.md' })).toBe('版 3 の CLAUDE.md に戻す');
    expect(l('skill_restored', { from: 3, name: 'a' })).toBe('版 3 の SKILL「a」に戻す');
    expect(l('files_changed', { count: 6 })).toBe('6 個のファイルを変更');
    expect(userLabel({ userName: null, userDeleted: false })).toBe('—');
    expect(userLabel({ userName: 'x', userDeleted: true })).toBe('削除されたアカウント');
  });
});

describe('buildTree', () => {
  it('根は指示ファイルと SKILL のディレクトリ。フォルダが先、名前の順', () => {
    const [inst, root] = buildTree(tree({ skills: [...tree().skills, skill('empty')] }));
    expect(inst).toMatchObject({ kind: 'instructions', path: 'AGENTS.md' });
    expect(root.children.map((c) => c.name)).toEqual(['api', 'empty', 'faq']);
    const faq = root.children[2];
    expect(faq.children.map((c) => `${c.kind}:${c.name}`)).toEqual(['folder:references', 'file:SKILL.md', 'file:z.md']);
    expect(faq.children[0].children.map((c) => c.path)).toEqual(['.agents/skills/faq/references/a.md', '.agents/skills/faq/references/b.md']);
    expect(filesUnder(faq)).toEqual([
      '.agents/skills/faq/references/a.md',
      '.agents/skills/faq/references/b.md',
      '.agents/skills/faq/SKILL.md',
      '.agents/skills/faq/z.md',
    ]);
    expect(filesUnder(inst)).toEqual(['AGENTS.md']);
  });
});

describe('AGENT 設定の画面', () => {
  let admin: Record<string, ReturnType<typeof vi.fn>>;
  let confirmSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    admin = {
      agentConfigTree: vi.fn().mockResolvedValue(tree()),
      agentHistory: vi.fn().mockResolvedValue({ items: [v(3, { latest: true }), v(2), v(1, { action: 'initial', previous: null })], total: 3 }),
      agentHistoryFile: vi.fn().mockResolvedValue({ path: 'x', before: 'A\n', after: 'B\n' }),
      agentHistoryCompare: vi.fn().mockResolvedValue({ from: 2, to: 3, changes: [{ path: 'AGENTS.md', kind: 'modified' }] }),
      agentHistoryCompareFile: vi.fn().mockResolvedValue({ from: 2, to: 3, before: 'A\n', after: 'B\n' }),
      agentConfigFile: vi.fn(async (p: string) => (p === 'AGENTS.md' ? { content: '# AGENTS', missingVars: [] } : { content: `内容 ${p}` })),
      commitAgentConfig: vi.fn().mockResolvedValue(4),
      setAgentVersionNote: vi.fn(async (_id: number, note: string) => note.trim() || null),
      generatedAgentsMd: vi.fn().mockResolvedValue('# 生成'),
      restoreAgentVersion: vi.fn().mockResolvedValue(4),
      system: vi.fn().mockResolvedValue({ knowledgeBases: [kb] }),
      agentTrial: vi.fn().mockResolvedValue(undefined),
      agentPreview: vi.fn(async (_p: string, c: string) => ({ content: `置換後 ${c}`, missingVars: [] })),
      agentLint: vi.fn().mockResolvedValue({ findings: [] }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: ChatService, useValue: { models: vi.fn().mockResolvedValue({ models: ['base'], defaultModel: 'base' }) } },
        { provide: AuthService, useValue: { config: signal({}) } },
      ],
    });
    confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => confirmSpy.mockRestore());

  async function create<T>(cls: Type<T>) {
    const f = TestBed.createComponent(cls);
    await f.whenStable();
    await tick();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const settle = async () => {
      await tick();
      await f.whenStable();
    };
    const q = <E extends Element = HTMLElement>(s: string) => el.querySelector(s) as E;
    const qa = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
    const item = (path: string) => q(`[role=treeitem][data-path="${path}"]`);
    return { f, c: f.componentInstance, el, settle, q, qa, item };
  }

  const key = (target: Element, k: string, extra: KeyboardEventInit = {}) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));

  it('ツリーと履歴を読み込み、何も開いていなければ案内を出す。SKILL のフォルダには説明と警告の印', async () => {
    const { qa, q, item } = await create(AgentConfigComponent);
    expect(qa('[role=treeitem]').map((x) => x.textContent?.trim())).toEqual(['AGENTS.md', '.agents/skills', 'api', 'faq']);
    expect(item('.agents/skills').getAttribute('aria-expanded')).toBe('true');
    expect(item('.agents/skills/faq').getAttribute('aria-expanded')).toBe('false');
    expect(item('.agents/skills/faq').getAttribute('title')).toBe('faq の説明');
    expect(item('.agents/skills/api').querySelector('[data-testid=tree-warning]')?.getAttribute('aria-label')).toContain('警告');
    expect(item('AGENTS.md').querySelector('[data-testid=tree-warning]')).toBeNull();
    expect(item('AGENTS.md').getAttribute('tabindex')).toBe('0');
    expect(q('[data-testid=editor-empty]').textContent).toContain('左のファイルを選んでください');
    expect(qa('[data-testid=history-row]').length).toBe(3);
    expect(q('[data-testid=history-latest]')).not.toBeNull();
    expect(q('[data-testid=history-note]').textContent).toContain('最新の 100 個まで');
  });

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('点検: 開いた直後に点検し、編集が止まってから送り直す。件数・重さの印・行、指摘を押すとその行を選ぶ(プレビューからは編集に戻る)', async () => {
    const { q, qa, item, settle, c, f } = await create(AgentConfigComponent);
    expect(admin['agentLint']).not.toHaveBeenCalled();
    item('AGENTS.md').click();
    await settle();
    expect(admin['agentLint']).toHaveBeenCalledExactlyOnceWith('AGENTS.md', '# AGENTS');
    expect(q('[data-testid=lint-none]').textContent).toContain('指摘はありません');
    expect(q('[data-testid=lint-counts]').textContent?.trim()).toBe('');
    admin['agentLint'].mockResolvedValueOnce({
      findings: [
        { level: 'error', rule: 'missing-var', message: 'エラーの説明', line: 2 },
        { level: 'warning', rule: 'body-empty', message: '警告の説明', line: null },
        { level: 'info', rule: 'body-template', message: '情報の説明', line: 9 },
      ],
    });
    c.content.set('a\nbcd\ne');
    await settle();
    // 編集が止まるまでは送らず、前の結果を出したまま
    expect(admin['agentLint']).toHaveBeenCalledTimes(1);
    expect(q('[data-testid=lint-none]')).not.toBeNull();
    await wait(450);
    await settle();
    expect(admin['agentLint']).toHaveBeenLastCalledWith('AGENTS.md', 'a\nbcd\ne');
    expect(q('[data-testid=lint-counts]').textContent).toContain('エラー 1・警告 1・情報 1');
    const items = qa('[data-testid=lint-item]');
    expect(items.map((x) => x.tagName)).toEqual(['BUTTON', 'DIV', 'BUTTON']);
    expect(items[0].textContent).toContain('2 行');
    expect(items[0].textContent).toContain('エラーの説明');
    expect(items.map((x) => x.querySelector('[role=img]')?.getAttribute('aria-label'))).toEqual(['エラー', '警告', '情報']);
    expect(items[1].textContent).not.toContain('行');
    const ta = q<HTMLTextAreaElement>('[data-testid=config-content]');
    items[0].click();
    expect(document.activeElement).toBe(ta);
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([2, 5]);
    // プレビュー中は編集に戻してから選ぶ。ない行は最後の行にする
    q('[data-testid=view-preview]').click();
    await settle();
    ta.style.lineHeight = '18px';
    qa('[data-testid=lint-item]')[2].click();
    await settle();
    expect(c.view()).toBe('edit');
    expect(ta.hidden).toBe(false);
    expect(document.activeElement).toBe(ta);
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([6, 7]);
    // 予約した点検は画面を閉じると取り消す
    c.content.set('x');
    await settle();
    f.destroy();
    await wait(450);
    expect(admin['agentLint']).toHaveBeenCalledTimes(2);
  });

  it('点検: 失敗しても保存でき、別のファイルを開くと前の指摘を消して新しいファイルを点検する(遅れた応答は捨てる)', async () => {
    const { q, qa, item, settle } = await create(AgentConfigComponent);
    admin['agentLint'].mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { error: { message: '点検できません' } } }));
    item('AGENTS.md').click();
    await settle();
    expect(q('[data-testid=lint-error]').textContent).toContain('点検できません');
    let resolve!: (v: unknown) => void;
    admin['agentLint'].mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    item('.agents/skills/api').click();
    await settle();
    item('.agents/skills/api/SKILL.md').click();
    await settle();
    expect(q('[data-testid=config-lint]').textContent).toContain('点検中');
    expect(q('[data-testid=lint-error]')).toBeNull();
    item('.agents/skills/faq').click();
    await settle();
    item('.agents/skills/faq/SKILL.md').click();
    await settle();
    resolve({ findings: [{ level: 'error', rule: 'name-mismatch', message: '古い', line: 1 }] });
    await settle();
    expect(admin['agentLint']).toHaveBeenLastCalledWith('.agents/skills/faq/SKILL.md', '内容 .agents/skills/faq/SKILL.md');
    expect(q('[data-testid=lint-none]')).not.toBeNull();
    expect(qa('[data-testid=lint-item]').length).toBe(0);
  });

  it('AI に渡る内容: 編集中の内容のプレビューを出し、編集に戻すと内容が残る。渡す / 渡さない SKILL と未設定の警告', async () => {
    const { q, item, settle, c } = await create(AgentConfigComponent);
    expect(q('[data-testid=view-preview]')).toBeNull();
    item('AGENTS.md').click();
    await settle();
    c.content.set('# 編集中');
    await settle();
    admin['agentPreview'].mockResolvedValueOnce({ content: '<b>置換後</b>', missingVars: ['KNOWLEDGE_DIR9'], skills: { passed: ['faq'], skipped: ['api'] } });
    q('[data-testid=view-preview]').click();
    await settle();
    expect(admin['agentPreview']).toHaveBeenCalledWith('AGENTS.md', '# 編集中');
    expect(q('[data-testid=config-preview]').textContent).toBe('<b>置換後</b>');
    expect(q('[data-testid=config-preview] b')).toBeNull();
    expect(q('[data-testid=preview-skills]').textContent).toContain('AI に渡す SKILL: faq');
    expect(q('[data-testid=preview-skills]').textContent).toContain('渡さない SKILL: api');
    expect(q('[data-testid=preview-missing]').textContent).toContain('KNOWLEDGE_DIR9');
    expect(q<HTMLTextAreaElement>('[data-testid=config-content]').hidden).toBe(true);
    expect(q<HTMLInputElement>('[data-testid=view-preview]').checked).toBe(true);
    q('[data-testid=view-edit]').click();
    await settle();
    expect(q('[data-testid=config-preview-wrap]')).toBeNull();
    expect(q<HTMLTextAreaElement>('[data-testid=config-content]').hidden).toBe(false);
    expect(q<HTMLTextAreaElement>('[data-testid=config-content]').value).toBe('# 編集中');
  });

  it('AI に渡る内容: SKILL のファイル・渡す SKILL なし・読み込み中・失敗・古い応答の破棄、ファイルを開く・差分で編集に戻る', async () => {
    const { q, item, settle, c } = await create(AgentConfigComponent);
    item('AGENTS.md').click();
    await settle();
    let resolve!: (v: unknown) => void;
    admin['agentPreview'].mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    q('[data-testid=view-preview]').click();
    await settle();
    expect(q('[data-testid=config-preview-wrap]').textContent).toContain('読み込み中');
    // 読み込み中に内容が変わったら、前の応答は捨てる
    c.content.set('# 新しい');
    await settle();
    resolve({ content: '古い', missingVars: [], skills: { passed: [], skipped: [] } });
    await settle();
    expect(q('[data-testid=config-preview]').textContent).toBe('置換後 # 新しい');
    admin['agentPreview'].mockResolvedValueOnce({ content: 'x', missingVars: [], skills: { passed: [], skipped: [] } });
    c.content.set('# 3');
    await settle();
    expect(q('[data-testid=preview-skills]').textContent).toContain('AI に渡す SKILL: なし');
    expect(q('[data-testid=preview-skills]').textContent).not.toContain('渡さない');
    admin['agentPreview'].mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { error: { message: '不正なパスです' } } }));
    c.content.set('# 4');
    await settle();
    expect(q('[data-testid=preview-error]').textContent).toContain('不正なパスです');
    let reject!: (e: unknown) => void;
    admin['agentPreview'].mockImplementationOnce(() => new Promise((_r, rej) => (reject = rej)));
    c.content.set('# 5');
    await settle();
    c.content.set('# 6');
    reject(new Error('古いエラー'));
    await settle();
    expect(q('[data-testid=preview-error]')).toBeNull();
    // 別のファイルを開くと編集に戻り、SKILL のファイルには SKILL の一覧を出さない
    item('.agents/skills/api').click();
    await settle();
    item('.agents/skills/api/SKILL.md').click();
    await settle();
    expect(q<HTMLInputElement>('[data-testid=view-edit]').checked).toBe(true);
    q('[data-testid=view-preview]').click();
    await settle();
    expect(admin['agentPreview']).toHaveBeenLastCalledWith('.agents/skills/api/SKILL.md', '内容 .agents/skills/api/SKILL.md');
    expect(q('[data-testid=preview-skills]')).toBeNull();
    expect(q('[data-testid=preview-missing]')).toBeNull();
    // 差分を出すと編集に戻る
    await c.openDiff(v(2), v(2).changes[0]);
    await settle();
    expect(c.view()).toBe('edit');
  });

  it('試し実行の欄を履歴の下で開閉し、開いているファイルと編集中の内容を渡し、別のファイルを開いても結果を保つ', async () => {
    const { q, item, settle, el, c } = await create(AgentConfigComponent);
    const toggle = q('[data-testid=trial-toggle]');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('開く');
    expect(q('[data-testid=config-trial]')).toBeNull();
    toggle.click();
    await settle();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toContain('閉じる');
    expect(q('[data-testid=agent-config]').classList.contains('trial-open')).toBe(true);
    // 履歴の下に置く
    expect(q('.config-history').nextElementSibling?.classList.contains('config-trial-card')).toBe(true);
    expect(q<HTMLInputElement>('[data-testid=trial-use-draft]').disabled).toBe(true);
    item('AGENTS.md').click();
    await settle();
    c.onEdit('# 編集中');
    await settle();
    expect(q<HTMLInputElement>('[data-testid=trial-use-draft]').checked).toBe(true);
    const t = q<HTMLTextAreaElement>('[data-testid=trial-question]');
    t.value = '質問';
    t.dispatchEvent(new Event('input'));
    admin['agentTrial'].mockImplementationOnce(async (_req: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ type: 'trial_result', content: '答え', routes: [], clarify: null, durationMs: 1, model: 'base', outputs: [], changes: 1 });
    });
    await settle();
    q('[data-testid=trial-run]').click();
    await settle();
    expect(admin['agentTrial'].mock.calls[0][0]).toMatchObject({ question: '質問', changes: [{ path: 'AGENTS.md', content: '# 編集中' }] });
    item('.agents/skills/api').click();
    await settle();
    item('.agents/skills/api/SKILL.md').click();
    await settle();
    expect(q('[data-testid=editor-path]').textContent).toContain('.agents/skills/api/SKILL.md');
    expect(q('[data-testid=trial-result]').textContent).toContain('答え');
    toggle.click();
    await settle();
    expect(q('[data-testid=config-trial]')).toBeNull();
    expect(el.querySelector('[data-testid=agent-config]')?.classList.contains('trial-open')).toBe(false);
  });

  it('指示ファイルの警告の印と、読み込みの失敗', async () => {
    admin['agentConfigTree'].mockResolvedValueOnce(tree({ instructionsMissingVars: ['KNOWLEDGE_DIR5'] }));
    admin['agentHistory'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: '履歴の失敗' } } }));
    const { item, q } = await create(AgentConfigComponent);
    expect(item('AGENTS.md').querySelector('[data-testid=tree-warning]')).not.toBeNull();
    expect(q('[data-testid=config-error]').textContent).toContain('履歴の失敗');
  });

  it('ツリーを読めなければエラーを出し、システム情報が読めなくても表なしで編集できる', async () => {
    admin['agentConfigTree'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: 'ツリーの失敗' } } }));
    admin['system'].mockRejectedValueOnce(new Error('x'));
    const { q, c } = await create(AgentConfigComponent);
    expect(q('[data-testid=config-error]').textContent).toContain('ツリーの失敗');
    expect(c.bases()).toEqual([]);
  });

  it('フォルダを開閉し、ファイルを左クリックで開く。指示ファイルは自動生成・説明・表が出る', async () => {
    const { q, item, settle, c } = await create(AgentConfigComponent);
    item('.agents/skills/faq').click();
    await settle();
    expect(item('.agents/skills/faq').getAttribute('aria-expanded')).toBe('true');
    expect(item('.agents/skills/faq/references')).not.toBeNull();
    item('.agents/skills/faq').click();
    await settle();
    expect(item('.agents/skills/faq/references')).toBeNull();

    item('AGENTS.md').click();
    await settle();
    expect(admin['agentConfigFile']).toHaveBeenCalledWith('AGENTS.md');
    expect(q('[data-testid=editor-path]').textContent).toBe('AGENTS.md');
    expect(q<HTMLTextAreaElement>('[data-testid=config-content]').value).toBe('# AGENTS');
    expect(q('[data-testid=config-generate]')).not.toBeNull();
    expect(item('AGENTS.md').getAttribute('aria-selected')).toBe('true');
    expect(q('[data-testid=config-help]').textContent).toContain('{{SYSTEMS}}');
    expect(q('[data-testid=knowledge-vars]')).not.toBeNull();
    expect(q('[data-testid=skill-knowledge]')).toBeNull();
    // 同じファイルをもう一度押しても読み直さない
    item('AGENTS.md').click();
    await settle();
    expect(admin['agentConfigFile']).toHaveBeenCalledTimes(1);
    expect(c.isInstructions()).toBe(true);
  });

  it('SKILL のファイルは参照するナレッジ・警告・説明を出し、開くと上のフォルダが開く', async () => {
    const { q, item, settle, c } = await create(AgentConfigComponent);
    await c.openFile('.agents/skills/faq/references/a.md');
    await settle();
    expect(item('.agents/skills/faq').getAttribute('aria-expanded')).toBe('true');
    expect(item('.agents/skills/faq/references/a.md').classList).toContain('active');
    expect(q('[data-testid=skill-knowledge]').textContent).toContain('sys1(KNOWLEDGE_DIR1)');
    expect(q('[data-testid=config-generate]')).toBeNull();
    expect(q('[data-testid=config-help]').textContent).toContain('そのスキルの参照するナレッジ');
    await c.openFile('.agents/skills/api/SKILL.md');
    await settle();
    expect(q('[data-testid=skill-knowledge-missing]').textContent).toContain('KNOWLEDGE_DIR9');
    expect(q('[data-testid=skill-knowledge]').textContent).toContain('なし');
  });

  it('編集は未保存の変更として溜まり、別のファイルを開いても確認なしで残る。元の内容に戻せば変更なしに戻る', async () => {
    const { q, qa, item, settle, c } = await create(AgentConfigComponent);
    await c.openFile('AGENTS.md');
    await settle();
    const ta = q<HTMLTextAreaElement>('[data-testid=config-content]');
    ta.value = '変更';
    ta.dispatchEvent(new Event('input'));
    await settle();
    expect(q('[data-testid=editor-dirty]')).not.toBeNull();
    expect(item('AGENTS.md').querySelector('[data-testid=tree-change]')?.textContent?.trim()).toBe('M');
    expect(q('[data-testid=draft-toggle]').textContent).toContain('未保存の変更 1 件');
    expect(q('[data-testid=config-save]')).toBeNull();
    await c.openFile('.agents/skills/faq/SKILL.md');
    await settle();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(q('[data-testid=editor-dirty]')).toBeNull();
    expect(qa('[data-testid=tree-change]').length).toBe(1);
    admin['agentConfigFile'].mockClear();
    await c.openFile('AGENTS.md');
    await settle();
    expect(c.content()).toBe('変更');
    expect(admin['agentConfigFile']).toHaveBeenCalledExactlyOnceWith('AGENTS.md');
    ta.value = '# AGENTS';
    ta.dispatchEvent(new Event('input'));
    await settle();
    expect(c.draft.changes()).toEqual([]);
    expect(q('[data-testid=editor-dirty]')).toBeNull();
  });

  it('続けて開いたとき、遅れて返った前のファイルの内容は使わない。読めなければエラー', async () => {
    let release!: (x: { content: string }) => void;
    admin['agentConfigFile'].mockImplementationOnce(() => new Promise((r) => (release = r)));
    const { c } = await create(AgentConfigComponent);
    const first = c.openFile('.agents/skills/faq/SKILL.md');
    await c.openFile('.agents/skills/faq/z.md');
    release({ content: '古い' });
    await first;
    expect(c.open()).toBe('.agents/skills/faq/z.md');
    expect(c.content()).toBe('内容 .agents/skills/faq/z.md');
    admin['agentConfigFile'].mockRejectedValueOnce(new HttpErrorResponse({ status: 404, error: { error: { message: 'ない' } } }));
    await c.openFile('.agents/skills/faq/SKILL.md');
    expect(c.error()).toBe('ない');
    expect(c.open()).toBe('.agents/skills/faq/z.md');
  });

  const typeNote = async (q: (s: string) => HTMLElement, settle: () => Promise<void>, text: string) => {
    const note = q('[data-testid=draft-note]') as HTMLInputElement;
    note.value = text;
    note.dispatchEvent(new Event('input'));
    await settle();
    return note;
  };

  it('未保存の変更をメモとまとめて保存し、変更とメモを空にして、ツリー・開いているファイル・履歴を読み直す。変更がなければ何もしない', async () => {
    const { q, settle, c } = await create(AgentConfigComponent);
    await c.commit();
    expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
    expect(q<HTMLButtonElement>('[data-testid=draft-save]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-testid=draft-discard]').disabled).toBe(true);
    expect(q<HTMLInputElement>('[data-testid=draft-note]').disabled).toBe(true);
    expect(q('[data-testid=draft-count]').textContent).toContain('未保存の変更はありません');
    await c.openFile('.agents/skills/faq/SKILL.md');
    await settle();
    c.onEdit('新しい');
    await settle();
    expect(q('[data-testid=draft-toggle]').textContent).toContain('未保存の変更 1 件');
    await typeNote(q, settle, '  直した  ');
    admin['agentConfigTree'].mockClear();
    admin['agentHistory'].mockClear();
    admin['agentConfigFile'].mockClear();
    q<HTMLButtonElement>('[data-testid=draft-save]').click();
    await settle();
    expect(admin['commitAgentConfig']).toHaveBeenCalledExactlyOnceWith(3, [{ path: '.agents/skills/faq/SKILL.md', content: '新しい' }], '  直した  ');
    expect(c.message()).toBe('1 件の変更を保存しました(版 4)');
    expect(c.draft.changes()).toEqual([]);
    expect(c.draft.note()).toBe('');
    expect(q<HTMLInputElement>('[data-testid=draft-note]').value).toBe('');
    expect(admin['agentConfigTree']).toHaveBeenCalled();
    expect(admin['agentHistory']).toHaveBeenCalled();
    expect(admin['agentConfigFile']).toHaveBeenCalledWith('.agents/skills/faq/SKILL.md');
    expect(c.content()).toBe('内容 .agents/skills/faq/SKILL.md');
    expect(c.saving()).toBe(false);
  });

  it('改善案の仮適用: 開く場所を受けて一覧を開き、保存できたらフィードバックを対応済みにする(失敗は知らせ、破棄では対応済みにしない)', async () => {
    const d = TestBed.inject(AgentConfigDraftService);
    d.focus.set({ path: '.agents/skills/faq/SKILL.md', message: '仮適用しました' });
    const { q, settle, c } = await create(AgentConfigComponent);
    expect(d.focus()).toBeNull();
    expect(c.message()).toBe('仮適用しました');
    expect(c.open()).toBe('.agents/skills/faq/SKILL.md');
    d.edit('AGENTS.md', 'x', '# AGENTS');
    d.feedbackIds.set([5, 6]);
    admin['setFeedbackStatus'] = vi.fn().mockResolvedValue(2);
    await c.commit();
    expect(admin['setFeedbackStatus']).toHaveBeenCalledWith([5, 6], 'done');
    expect(c.message()).toContain('フィードバック 2 件を対応済みにしました');
    d.edit('AGENTS.md', 'y', '# AGENTS');
    d.feedbackIds.set([7]);
    admin['setFeedbackStatus'].mockRejectedValueOnce(new Error('x'));
    await c.commit();
    await settle();
    expect(c.error()).toContain('対応済みにできませんでした');
    d.edit('AGENTS.md', 'z', '# AGENTS');
    d.feedbackIds.set([8]);
    admin['setFeedbackStatus'].mockClear();
    c.discardAll();
    await c.commit();
    expect(admin['setFeedbackStatus']).not.toHaveBeenCalled();
    expect(q('[data-testid=draft-count]')).not.toBeNull();
  });

  it('メモの欄の Enter で保存する(日本語入力の変換中は除く)。何も変わらなければその旨を出す。履歴がまだなければ読んで base にする', async () => {
    const { q, settle, c } = await create(AgentConfigComponent);
    await c.openFile('AGENTS.md');
    await settle();
    c.onEdit('x');
    await settle();
    const note = await typeNote(q, settle, 'メモ');
    note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    await settle();
    expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
    admin['commitAgentConfig'].mockResolvedValueOnce(null);
    c.items.set([]);
    note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    expect(admin['commitAgentConfig']).toHaveBeenCalledExactlyOnceWith(3, [{ path: 'AGENTS.md', content: 'x' }], 'メモ');
    expect(c.message()).toBe('今の内容と同じため、変更はありません');
    // 変更がなければ Enter でも保存しない
    note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    expect(admin['commitAgentConfig']).toHaveBeenCalledTimes(1);
  });

  it('保存に失敗したら、変更とメモを保ってエラーを帯の下に出す。競合(409)は履歴を読み直して促す', async () => {
    const { q, settle, c } = await create(AgentConfigComponent);
    await c.openFile('AGENTS.md');
    await settle();
    c.onEdit('{{KNOWLEDGE_DIR9}}');
    await typeNote(q, settle, '残るメモ');
    admin['commitAgentConfig'].mockRejectedValueOnce(
      new HttpErrorResponse({ status: 400, error: { error: { message: '設定されていない環境変数: KNOWLEDGE_DIR9' } } }),
    );
    await c.commit();
    await settle();
    expect(q('[data-testid=draft-error]').textContent).toContain('KNOWLEDGE_DIR9');
    expect(c.draft.changes().length).toBe(1);
    expect(c.draft.note()).toBe('残るメモ');
    expect(c.content()).toBe('{{KNOWLEDGE_DIR9}}');
    admin['agentHistory'].mockClear();
    admin['commitAgentConfig'].mockRejectedValueOnce(new HttpErrorResponse({ status: 409, error: { error: { message: '競合' } } }));
    await c.commit();
    await settle();
    expect(q('[data-testid=draft-error]').textContent).toContain('ほかの管理者の変更が先に保存されています');
    expect(admin['agentHistory']).toHaveBeenCalled();
    expect(c.draft.changes().length).toBe(1);
    // 次の保存でエラーを消す
    await c.commit();
    await settle();
    expect(q('[data-testid=draft-error]')).toBeNull();
  });

  it('保存できたら、指示ファイルの未設定の警告は消える', async () => {
    admin['agentConfigFile'].mockResolvedValueOnce({ content: '{{KNOWLEDGE_DIR5}}', missingVars: ['KNOWLEDGE_DIR5'] });
    const { q, settle, c } = await create(AgentConfigComponent);
    await c.openFile('AGENTS.md');
    await settle();
    expect(q('[data-testid=agents-md-missing]').textContent).toContain('KNOWLEDGE_DIR5');
    c.onEdit('# 直した');
    await c.commit();
    await settle();
    expect(q('[data-testid=agents-md-missing]')).toBeNull();
  });

  it('設定から自動生成: 確認して編集欄に入れ(未保存の変更になる)、保存はしない。取り消し・失敗・指示ファイル以外では変えない', async () => {
    const { c } = await create(AgentConfigComponent);
    await c.generate();
    expect(admin['generatedAgentsMd']).not.toHaveBeenCalled();
    await c.openFile('AGENTS.md');
    confirmSpy.mockReturnValueOnce(false);
    await c.generate();
    expect(c.content()).toBe('# AGENTS');
    await c.generate();
    expect(c.content()).toBe('# 生成');
    expect(c.draft.changes()).toEqual([{ kind: 'modified', path: 'AGENTS.md', from: 'AGENTS.md', edited: true }]);
    expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
    expect(c.message()).toContain('「変更を保存」を押してください');
    admin['generatedAgentsMd'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: '生成の失敗' } } }));
    await c.generate();
    expect(c.error()).toBe('生成の失敗');
    expect(c.content()).toBe('# 生成');
    expect(c.generating()).toBe(false);
    c.onEdit('');
    confirmSpy.mockClear();
    await c.generate();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  describe('SKILL の zip の取り込みと書き出し', () => {
    const rightClick = async (r: Awaited<ReturnType<typeof create>>, path: string, item: string) => {
      r.item(path).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 }));
      await r.settle();
      r.q<HTMLButtonElement>(`[data-testid=menu-${item}]`).click();
      await r.settle();
    };
    const pick = async (r: Awaited<ReturnType<typeof create>>, name = 'skills.zip') => {
      const input = r.q<HTMLInputElement>('[data-testid=import-file]');
      Object.defineProperty(input, 'files', { value: [new File(['z'], name)], configurable: true });
      input.dispatchEvent(new Event('change'));
      await r.settle();
    };
    const importReply = {
      skills: [
        {
          name: 'faq',
          files: [
            { path: 'SKILL.md', content: '新しい SKILL' },
            { path: 'z.md', content: 'Z' },
            { path: 'new.md', content: 'N' },
          ],
        },
        { name: 'fresh', files: [{ path: 'SKILL.md', content: 'F' }] },
      ],
      skipped: [{ path: '__MACOSX/x', reason: '不要なファイルです' }],
    };

    it('書き出し: 保存済みの SKILL だけに出し、ダウンロードのリンクを押す。未保存の変更があれば確かめる', async () => {
      admin['agentConfigExportUrl'] = vi.fn((s?: string) => `/x/${s ?? 'all'}`);
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      const r = await create(AgentConfigComponent);
      await rightClick(r, '.agents/skills/faq', 'export');
      expect(admin['agentConfigExportUrl']).toHaveBeenLastCalledWith('faq');
      expect(click).toHaveBeenCalledTimes(1);
      await rightClick(r, '.agents/skills', 'export-all');
      expect(admin['agentConfigExportUrl']).toHaveBeenLastCalledWith(undefined);
      // 未保存の変更は含まれない
      await r.c.openFile('.agents/skills/faq/z.md');
      r.c.onEdit('変えた');
      await r.settle();
      confirmSpy.mockReturnValueOnce(false);
      await rightClick(r, '.agents/skills/faq', 'export');
      expect(confirmSpy).toHaveBeenLastCalledWith('未保存の変更は書き出しに含まれません。保存済みの内容を書き出しますか?');
      expect(click).toHaveBeenCalledTimes(2);
      await rightClick(r, '.agents/skills/faq', 'export');
      expect(click).toHaveBeenCalledTimes(3);
      // 別の SKILL の変更は、その SKILL の書き出しに関係しない
      confirmSpy.mockClear();
      await rightClick(r, '.agents/skills/api', 'export');
      expect(confirmSpy).not.toHaveBeenCalled();
      // 保存していない新しい SKILL には出さない
      await r.c.onAction({ type: 'create-skill', name: 'brand-new', description: '' });
      await r.settle();
      r.item('.agents/skills/brand-new').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await r.settle();
      expect(r.qa('[role=menuitem]').map((b) => b.textContent?.trim())).toEqual(['新しいファイル', '名前の変更', '削除']);
      click.mockRestore();
    });

    it('取り込み: zip を選ぶと SKILL ごとの新規・置き換えと取り込まないファイルを出し、取り消せる', async () => {
      admin['importSkills'] = vi.fn().mockResolvedValue(importReply);
      const r = await create(AgentConfigComponent);
      const click = vi.spyOn(r.q<HTMLInputElement>('[data-testid=import-file]'), 'click').mockImplementation(() => undefined);
      await rightClick(r, '.agents/skills', 'import');
      expect(click).toHaveBeenCalled();
      await pick(r);
      expect(admin['importSkills']).toHaveBeenCalledTimes(1);
      expect((admin['importSkills'].mock.calls[0][0] as File).name).toBe('skills.zip');
      expect(r.q('[data-testid=import-popup]').textContent).toContain('skills.zip から取り込む SKILL');
      expect(r.q('[data-testid=import-popup]').style.left).toBe('30px');
      expect(r.qa('[data-testid=import-skill]').map((x) => x.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        'faq置き換え3 ファイル',
        'fresh新規1 ファイル',
      ]);
      expect(r.q('[data-testid=import-skipped]').textContent).toContain('__MACOSX/x');
      expect(r.c.draft.changes()).toEqual([]);
      r.q<HTMLButtonElement>('[data-testid=import-cancel]').click();
      await r.settle();
      expect(r.q('[data-testid=import-popup]')).toBeNull();
      // Esc・外のクリックでも閉じる
      await pick(r);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await r.settle();
      expect(r.q('[data-testid=import-popup]')).toBeNull();
      await pick(r);
      r.q('[data-testid=import-popup]').dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await r.settle();
      expect(r.q('[data-testid=import-popup]')).not.toBeNull();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await r.settle();
      expect(r.q('[data-testid=import-popup]')).toBeNull();
      // ファイルを選ばなかったとき(キャンセル)は何もしない
      admin['importSkills'].mockClear();
      Object.defineProperty(r.q<HTMLInputElement>('[data-testid=import-file]'), 'files', { value: [], configurable: true });
      r.q('[data-testid=import-file]').dispatchEvent(new Event('change'));
      await r.settle();
      expect(admin['importSkills']).not.toHaveBeenCalled();
    });

    it('取り込み: 失敗はエラーに出して何も加えない', async () => {
      admin['importSkills'] = vi
        .fn()
        .mockRejectedValue(new HttpErrorResponse({ status: 400, error: { error: { code: 'VALIDATION', message: '取り込める SKILL がありません' } } }));
      const r = await create(AgentConfigComponent);
      await pick(r, 'bad.zip');
      expect(r.q('[data-testid=config-error]').textContent).toContain('bad.zip を取り込めません: 取り込める SKILL がありません');
      expect(r.q('[data-testid=import-popup]')).toBeNull();
      expect(r.c.draft.changes()).toEqual([]);
    });

    it('取り込み: 「未保存の変更に加える」で置き換えは編集・削除・追加、新規は追加にし、メモと開くファイルを設定する', async () => {
      admin['importSkills'] = vi.fn().mockResolvedValue(importReply);
      const r = await create(AgentConfigComponent);
      await pick(r);
      r.q<HTMLButtonElement>('[data-testid=import-ok]').click();
      await r.settle();
      const kinds = Object.fromEntries(r.c.draft.changes().map((c) => [c.path, c.kind]));
      expect(kinds).toEqual({
        '.agents/skills/faq/SKILL.md': 'modified',
        '.agents/skills/faq/z.md': 'modified',
        '.agents/skills/faq/new.md': 'added',
        '.agents/skills/faq/references/a.md': 'deleted',
        '.agents/skills/faq/references/b.md': 'deleted',
        '.agents/skills/fresh/SKILL.md': 'added',
      });
      expect(r.c.draft.note()).toBe('取り込み: faq, fresh');
      expect(r.c.open()).toBe('.agents/skills/faq/SKILL.md');
      expect(r.q('[data-testid=config-message]').textContent).toBe('2 個の SKILL を取り込みました。確かめて「変更を保存」を押してください');
      expect(r.q('[data-testid=draft-list]')).not.toBeNull();
      expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
    });

    it('取り込み: 保存済みと同じ内容なら変更なし。メモが入っていれば残す。未保存の変更がある SKILL は確かめ、取り消したら何も加えない', async () => {
      admin['importSkills'] = vi
        .fn()
        .mockResolvedValue({ skills: [{ name: 'faq', files: [{ path: 'SKILL.md', content: '内容 .agents/skills/faq/SKILL.md' }] }], skipped: [] });
      const r = await create(AgentConfigComponent);
      await r.c.openFile('.agents/skills/faq/z.md');
      r.c.onEdit('手で変えた');
      r.c.draft.note.set('手書きのメモ');
      await r.settle();
      confirmSpy.mockReturnValueOnce(false);
      await pick(r);
      r.q<HTMLButtonElement>('[data-testid=import-ok]').click();
      await r.settle();
      expect(confirmSpy).toHaveBeenLastCalledWith(expect.stringContaining('・faq'));
      expect(r.c.draft.changes().map((c) => c.path)).toEqual(['.agents/skills/faq/z.md']);
      expect(r.q('[data-testid=import-popup]')).not.toBeNull();
      r.q<HTMLButtonElement>('[data-testid=import-ok]').click();
      await r.settle();
      // z.md の変更は(zip にないため)削除に置き換わり、SKILL.md は同じ内容なので変更なし
      expect(Object.fromEntries(r.c.draft.changes().map((c) => [c.path, c.kind]))).toEqual({
        '.agents/skills/faq/z.md': 'deleted',
        '.agents/skills/faq/references/a.md': 'deleted',
        '.agents/skills/faq/references/b.md': 'deleted',
      });
      expect(r.c.draft.note()).toBe('手書きのメモ');
    });

    it('取り込み: 保存済みの内容を読めなければ、何も加えずエラー。削除した SKILL は、同じパスの置き換えとして戻る', async () => {
      admin['importSkills'] = vi.fn().mockResolvedValue({ skills: [{ name: 'faq', files: [{ path: 'SKILL.md', content: 'x' }] }], skipped: [] });
      const r = await create(AgentConfigComponent);
      admin['agentConfigFile'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { code: 'X', message: '読めません' } } }));
      await pick(r);
      r.q<HTMLButtonElement>('[data-testid=import-ok]').click();
      await r.settle();
      expect(r.q('[data-testid=config-error]').textContent).toContain('skills.zip を取り込めません: 読めません');
      expect(r.c.draft.changes()).toEqual([]);
      // 削除した SKILL(作業中にない)は新規になり、保存済みのパスは置き換えとして戻る
      r.c.draft.remove('.agents/skills/api');
      admin['importSkills'].mockResolvedValue({ skills: [{ name: 'api', files: [{ path: 'SKILL.md', content: '新' }] }], skipped: [] });
      await pick(r);
      expect(r.q('[data-testid=import-kind]').textContent).toBe('新規');
      r.q<HTMLButtonElement>('[data-testid=import-ok]').click();
      await r.settle();
      expect(r.c.draft.changes()).toEqual([{ kind: 'modified', path: '.agents/skills/api/SKILL.md', from: '.agents/skills/api/SKILL.md', edited: true }]);
    });
  });

  describe('右クリックのメニュー', () => {
    it('場所に応じた項目を出す。指示ファイル・SKILL.md には出さない', async () => {
      const { q, qa, item, settle, c } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/faq/references/a.md');
      await settle();
      const menuOf = async (path: string) => {
        item(path).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 }));
        await settle();
        return qa('[role=menuitem]').map((b) => b.textContent?.trim());
      };
      expect(await menuOf('AGENTS.md')).toEqual([]);
      expect(await menuOf('.agents/skills')).toEqual(['新しい SKILL', 'zip から取り込む', 'すべての SKILL を zip で書き出す']);
      expect(q('[data-testid=context-menu]').style.left).toBe('10px');
      expect(await menuOf('.agents/skills/faq')).toEqual(['新しいファイル', '名前の変更', '削除', 'zip で書き出す']);
      expect(await menuOf('.agents/skills/faq/references')).toEqual(['新しいファイル', '名前の変更', '削除']);
      expect(await menuOf('.agents/skills/faq/SKILL.md')).toEqual([]);
      expect(await menuOf('.agents/skills/faq/references/a.md')).toEqual(['名前の変更', '削除']);
      expect(document.activeElement?.textContent?.trim()).toBe('名前の変更');
    });

    it('キーボード: メニューキー・Shift+F10 で出し、↑↓ で選び、Esc で閉じて項目に戻る。外を押すと閉じる', async () => {
      const { q, qa, item, settle } = await create(AgentConfigComponent);
      key(item('.agents/skills'), 'ContextMenu');
      await settle();
      expect(q('[data-testid=context-menu]')).not.toBeNull();
      key(q('[role=menuitem]'), 'Escape');
      await settle();
      expect(q('[data-testid=context-menu]')).toBeNull();
      expect(document.activeElement).toBe(item('.agents/skills'));
      key(item('.agents/skills/faq'), 'F10', { shiftKey: true });
      await settle();
      const items = qa('[role=menuitem]');
      key(items[0], 'ArrowDown');
      expect(document.activeElement).toBe(items[1]);
      key(items[1], 'ArrowUp');
      key(items[0], 'ArrowUp');
      expect(document.activeElement).toBe(items[3]);
      key(items[3], 'x');
      expect(q('[data-testid=context-menu]')).not.toBeNull();
      q('[role=menuitem]').dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await settle();
      expect(q('[data-testid=context-menu]')).not.toBeNull();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await settle();
      expect(q('[data-testid=context-menu]')).toBeNull();
      key(item('.agents/skills/faq'), 'F10');
      await settle();
      expect(q('[data-testid=context-menu]')).toBeNull();
    });

    it('ツリーのキーボード: ↑↓ で移動、→← で開閉・親へ、Enter で開く', async () => {
      const { item, settle, c } = await create(AgentConfigComponent);
      key(item('AGENTS.md'), 'ArrowUp');
      key(item('AGENTS.md'), 'ArrowDown');
      await settle();
      expect(document.activeElement).toBe(item('.agents/skills'));
      key(item('.agents/skills'), 'ArrowLeft');
      await settle();
      expect(item('.agents/skills').getAttribute('aria-expanded')).toBe('false');
      key(item('.agents/skills'), 'ArrowRight');
      await settle();
      expect(item('.agents/skills').getAttribute('aria-expanded')).toBe('true');
      key(item('.agents/skills'), 'ArrowRight');
      await settle();
      expect(document.activeElement).toBe(item('.agents/skills/api'));
      key(item('.agents/skills/api'), 'ArrowLeft');
      await settle();
      expect(document.activeElement).toBe(item('.agents/skills'));
      key(item('.agents/skills'), 'Enter');
      await settle();
      expect(item('.agents/skills').getAttribute('aria-expanded')).toBe('false');
      key(item('AGENTS.md'), 'Enter');
      await settle();
      expect(c.open()).toBe('AGENTS.md');
      key(item('AGENTS.md'), 'ArrowRight');
      key(item('AGENTS.md'), 'Home');
      await settle();
      expect(c.open()).toBe('AGENTS.md');
    });

    async function viaMenu(path: string, menu: string, inputs: Record<string, string> = {}, ok = true) {
      const r = await create(AgentConfigComponent);
      const parts = path.split('/');
      for (let i = 3; i < parts.length; i++) {
        const up = parts.slice(0, i).join('/');
        if (r.item(up).getAttribute('aria-expanded') === 'false') r.item(up).click();
        await r.settle();
      }
      r.item(path).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await r.settle();
      r.q<HTMLButtonElement>(`[data-testid=menu-${menu}]`).click();
      await r.settle();
      for (const [k, val] of Object.entries(inputs)) {
        const input = r.q<HTMLInputElement>(`[data-testid=popup-${k}]`);
        input.value = val;
        input.dispatchEvent(new Event('input'));
      }
      await r.settle();
      if (ok) {
        r.q<HTMLButtonElement>('[data-testid=popup-ok]').click();
        await r.settle();
        await r.settle();
      }
      return r;
    }

    it('新しい SKILL: 名前と説明を入れると、雛形の SKILL.md が未保存の変更(追加)になって開く。API は呼ばない', async () => {
      const { c, item } = await viaMenu('.agents/skills', 'new-skill', { name: 'newskill', desc: '説明' });
      expect(c.open()).toBe('.agents/skills/newskill/SKILL.md');
      expect(c.content()).toBe('---\nname: newskill\ndescription: 説明\n---\n\n# newskill\n\n手順を記述してください。\n');
      expect(c.draft.changes()).toEqual([{ kind: 'added', path: '.agents/skills/newskill/SKILL.md', from: null, edited: false }]);
      expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
      expect(item('.agents/skills/newskill/SKILL.md').querySelector('[data-testid=tree-change]')?.textContent?.trim()).toBe('A');
    });

    it('新しいファイル: フォルダからの相対パスで作り、空で開く', async () => {
      const { c } = await viaMenu('.agents/skills/faq', 'new-file', { name: 'references/new.md' });
      expect(c.draft.changes()).toEqual([{ kind: 'added', path: '.agents/skills/faq/references/new.md', from: null, edited: false }]);
      expect(c.open()).toBe('.agents/skills/faq/references/new.md');
      expect(c.content()).toBe('');
      expect(c.loaded()).toBe(true);
      // 新しいファイルの内容は、そのまま作業中の内容になる
      c.onEdit('中身');
      expect(c.draft.toChanges()).toContainEqual({ path: '.agents/skills/faq/references/new.md', content: '中身' });
    });

    it('名前の入力の誤りはその場で出し、未保存の変更に加えない(既にある・名前の規則・フォルダと同名・SKILL をまたぐ)', async () => {
      const r = await viaMenu('.agents/skills/faq', 'new-file', { name: 'z.md' });
      expect(r.q('[data-testid=popup-error]').textContent).toContain('既にあります');
      expect(r.q('[data-testid=tree-popup]')).not.toBeNull();
      expect(r.c.draft.changes()).toEqual([]);
      const type = async (name: string) => {
        const input = r.q<HTMLInputElement>('[data-testid=popup-name]');
        input.value = name;
        input.dispatchEvent(new Event('input'));
        r.q<HTMLButtonElement>('[data-testid=popup-ok]').click();
        await r.settle();
        return r.q('[data-testid=popup-error]')?.textContent ?? '';
      };
      expect(await type('references')).toContain('フォルダがあります');
      expect(await type('z.md/x.md')).toContain('ファイルのため');
      expect(await type('../x.md')).toContain('パスが正しくありません');
      expect(await type('.hidden')).toContain('パスが正しくありません');
      expect(await type('a'.repeat(600))).toContain('パスが長すぎます');
      expect(r.c.draft.changes()).toEqual([]);
      // 正しい名前にすると加わり、誤りの表示は消える
      expect(await type('ok.md')).toBe('');
      expect(r.c.draft.changes().length).toBe(1);
      const s = await viaMenu('.agents/skills', 'new-skill', { name: 'Bad Name', desc: '' });
      expect(s.q('[data-testid=popup-error]').textContent).toContain('小文字の英数字');
      const input = s.q<HTMLInputElement>('[data-testid=popup-name]');
      input.value = 'faq';
      input.dispatchEvent(new Event('input'));
      s.q<HTMLButtonElement>('[data-testid=popup-ok]').click();
      await s.settle();
      expect(s.q('[data-testid=popup-error]').textContent).toContain('SKILL「faq」は既にあります');
      expect(s.c.draft.changes().map((x) => x.path)).toEqual(['.agents/skills/faq/ok.md']);
    });

    it('名前の変更: 今の名前を入れて出し、変えたら未保存の変更になる(フォルダは中のファイルすべて)。開いていたファイルは新しいパスで開いたまま', async () => {
      const r = await viaMenu('.agents/skills/faq/references', 'rename', {}, false);
      expect(r.q<HTMLInputElement>('[data-testid=popup-name]').value).toBe('references');
      r.c.open.set('.agents/skills/faq/references/a.md');
      const input = r.q<HTMLInputElement>('[data-testid=popup-name]');
      input.value = 'refs';
      input.dispatchEvent(new Event('input'));
      r.q<HTMLButtonElement>('[data-testid=popup-ok]').click();
      await r.settle();
      expect(r.c.draft.changes().map((x) => `${x.kind}:${x.from}→${x.path}`)).toEqual([
        'renamed:.agents/skills/faq/references/a.md→.agents/skills/faq/refs/a.md',
        'renamed:.agents/skills/faq/references/b.md→.agents/skills/faq/refs/b.md',
      ]);
      expect(r.c.open()).toBe('.agents/skills/faq/refs/a.md');
      expect(r.item('.agents/skills/faq/refs/a.md').querySelector('[data-testid=tree-change]')?.getAttribute('title')).toBe(
        '.agents/skills/faq/references/a.md から名前を変更',
      );
      // 開いていないファイルの名前の変更では、開いているファイルは変わらない
      await r.c.onAction({ type: 'rename', from: '.agents/skills/api', to: '.agents/skills/api2' });
      expect(r.c.open()).toBe('.agents/skills/faq/refs/a.md');
      expect(r.c.draft.changes().filter((x) => x.path.includes('api2')).length).toBe(1);
      // 名前を変えたファイルを開くと、元のパスの内容を読む
      admin['agentConfigFile'].mockClear();
      await r.c.openFile('.agents/skills/faq/refs/b.md');
      expect(admin['agentConfigFile']).toHaveBeenCalledWith('.agents/skills/faq/references/b.md');
    });

    it('名前の変更の誤り: 同じパスがある・SKILL をまたぐ・SKILL.md・自分の中・SKILL の名前の規則', async () => {
      const r = await create(AgentConfigComponent);
      const check = (a: TreeAction) => r.c.checkAction(a);
      expect(check({ type: 'rename', from: '.agents/skills/faq/z.md', to: '.agents/skills/faq/references/a.md' })).toContain('既にあります');
      expect(check({ type: 'rename', from: '.agents/skills/faq/z.md', to: '.agents/skills/api/z.md' })).toContain('ほかの SKILL へは移せません');
      expect(check({ type: 'rename', from: '.agents/skills/faq/z.md', to: '.agents/skills/faq/SKILL.md' })).toContain('SKILL.md');
      expect(check({ type: 'rename', from: '.agents/skills/faq/references', to: '.agents/skills/faq/references/in/x' })).toContain('自分自身の中');
      expect(check({ type: 'rename', from: '.agents/skills/faq/references', to: '.agents/skills/faq/z.md' })).toContain('ファイルのため');
      expect(check({ type: 'rename', from: '.agents/skills/api', to: '.agents/skills/Bad' })).toContain('小文字の英数字');
      expect(check({ type: 'rename', from: '.agents/skills/api', to: '.agents/skills/faq' })).toContain('既にあります');
      expect(check({ type: 'rename', from: '.agents/skills/api', to: '.agents/skills/api2' })).toBeNull();
      expect(check({ type: 'rename', from: '.agents/skills/faq/z.md', to: '.agents/skills/faq/y.md' })).toBeNull();
      expect(check({ type: 'delete', node: { name: 'x', path: 'x', kind: 'file', skill: null, depth: 0, children: [] }, files: [] })).toBeNull();
    });

    it('入力: 空・同じ名前は何もしない。Esc・取り消し・外のクリックで閉じる', async () => {
      const r = await viaMenu('.agents/skills/faq/z.md', 'rename');
      expect(r.c.draft.changes()).toEqual([]);
      await viaMenu('.agents/skills/faq', 'new-file', { name: ' / ' });
      const tr = r.f.debugElement.query((d) => d.componentInstance instanceof ConfigTreeComponent).componentInstance as ConfigTreeComponent;
      const actions: TreeAction[] = [];
      tr.action.subscribe((a) => actions.push(a));
      for (const close of ['escape', 'cancel', 'outside'] as const) {
        r.item('.agents/skills').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        await r.settle();
        r.q<HTMLButtonElement>('[data-testid=menu-new-skill]').click();
        await r.settle();
        expect(r.q('[data-testid=tree-popup]')).not.toBeNull();
        r.q('[data-testid=popup-name]').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        if (close === 'escape') key(r.q('[data-testid=popup-name]'), 'Escape');
        else if (close === 'cancel') r.q<HTMLButtonElement>('[data-testid=tree-popup] button[type=button]').click();
        else document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        await r.settle();
        expect(r.q('[data-testid=tree-popup]')).toBeNull();
      }
      tr.cancel();
      expect(actions).toEqual([]);
    });

    it('削除: ファイル・フォルダ・SKILL は確認なしで未保存の変更(削除)になり、取り消し線で残る。開いていたファイルがなくなれば閉じる', async () => {
      const r = await create(AgentConfigComponent);
      await r.c.openFile('.agents/skills/faq/references/a.md');
      await r.settle();
      r.item('.agents/skills/faq/references').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await r.settle();
      r.q<HTMLButtonElement>('[data-testid=menu-delete]').click();
      await r.settle();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(r.c.draft.changes().map((x) => `${x.kind}:${x.path}`)).toEqual([
        'deleted:.agents/skills/faq/references/a.md',
        'deleted:.agents/skills/faq/references/b.md',
      ]);
      expect(r.c.open()).toBeNull();
      // 取り消し線で残り、開けず、メニューは「削除を取り消す」だけ
      expect(r.item('.agents/skills/faq/references/a.md').classList.contains('deleted')).toBe(true);
      expect(r.item('.agents/skills/faq/references').classList.contains('deleted')).toBe(true);
      expect(r.item('.agents/skills/faq/references/a.md').querySelector('[data-testid=tree-change]')?.textContent?.trim()).toBe('D');
      r.item('.agents/skills/faq/references/a.md').click();
      await r.settle();
      expect(r.c.open()).toBeNull();
      r.item('.agents/skills/faq/references/a.md').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await r.settle();
      expect(r.qa('[role=menuitem]').map((b) => b.textContent?.trim())).toEqual(['削除を取り消す']);
      r.q<HTMLButtonElement>('[data-testid=menu-undelete]').click();
      await r.settle();
      expect(r.c.draft.changes().map((x) => x.path)).toEqual(['.agents/skills/faq/references/b.md']);
      expect(r.item('.agents/skills/faq/references').classList.contains('deleted')).toBe(false);
      // 1 つのファイルの削除と、SKILL ごとの削除・取り消し
      const faq = buildTree(tree())[1].children[1];
      const z = faq.children.find((n) => n.name === 'z.md')!;
      await r.c.openFile('.agents/skills/faq/z.md');
      await r.c.onAction({ type: 'delete', node: z, files: [z.path] });
      expect(r.c.open()).toBeNull();
      await r.c.openFile('.agents/skills/api/SKILL.md');
      await r.c.onAction({ type: 'delete', node: faq, files: filesUnder(faq) });
      expect(r.c.open()).toBe('.agents/skills/api/SKILL.md');
      expect(r.c.draft.changes().filter((x) => x.kind === 'deleted').length).toBe(4);
      await r.settle();
      expect(r.item('.agents/skills/faq').classList.contains('deleted')).toBe(true);
      expect(r.item('.agents/skills/faq').querySelector('[data-testid=tree-change]')?.textContent?.trim()).toBe('D');
      await r.c.onAction({ type: 'undelete', node: faq, files: filesUnder(faq) });
      expect(r.c.draft.changes()).toEqual([]);
    });

    it('削除を取り消せないとき(同じパスに新しいファイルを作っていた)は説明を出す', async () => {
      const r = await create(AgentConfigComponent);
      const z = '.agents/skills/faq/z.md';
      r.c.draft.rename(z, '.agents/skills/faq/y.md');
      r.c.draft.add(z, '新しい');
      expect(r.c.draft.changes().map((x) => `${x.kind}:${x.path}`)).toEqual(['renamed:.agents/skills/faq/y.md', 'added:.agents/skills/faq/z.md']);
      const y = r.c.draft.marks().get('.agents/skills/faq/y.md')!;
      await r.c.revert(y);
      expect(r.c.draftError()).toContain('と同じ名前のファイルがあるため、元に戻せません');
      expect(r.c.draft.changes().length).toBe(2);
    });
  });

  describe('未保存の変更の帯', () => {
    async function withChanges() {
      const r = await create(AgentConfigComponent);
      await r.c.openFile('AGENTS.md');
      await r.settle();
      r.c.onEdit('編集後');
      await r.c.onAction({ type: 'create-file', path: '.agents/skills/faq/new.md' });
      const faq = buildTree(tree())[1].children[1];
      await r.c.onAction({ type: 'delete', node: faq.children.find((n) => n.name === 'z.md')!, files: ['.agents/skills/faq/z.md'] });
      await r.c.onAction({ type: 'rename', from: '.agents/skills/api/SKILL.md', to: '.agents/skills/api/NEW.md' });
      await r.settle();
      return r;
    }

    it('件数を押すと一覧を開き、種類・パス(名前の変更は元 → 新)・差分・元に戻すを出す。パスを押すとそのファイルを開く。削除は開かない', async () => {
      const r = await withChanges();
      expect(r.q('[data-testid=draft-toggle]').textContent).toContain('未保存の変更 4 件');
      expect(r.q('[data-testid=draft-list]')).toBeNull();
      r.q('[data-testid=draft-toggle]').click();
      await r.settle();
      const rows = r.qa('[data-testid=draft-row]');
      expect(rows.map((x) => x.textContent?.replace(/\s+/g, ''))).toEqual([
        '名前の変更.agents/skills/api/SKILL.md→.agents/skills/api/NEW.md差分元に戻す'.replace('→', '→'),
        '追加.agents/skills/faq/new.md差分元に戻す',
        '削除.agents/skills/faq/z.md差分元に戻す',
        '変更AGENTS.md差分元に戻す',
      ]);
      expect(rows[2].querySelector('[data-testid=draft-open]')).toBeNull();
      expect(rows[0].querySelector('[data-testid=draft-from]')?.textContent).toContain('SKILL.md');
      rows[1].querySelector<HTMLButtonElement>('[data-testid=draft-open]')!.click();
      await r.settle();
      expect(r.c.open()).toBe('.agents/skills/faq/new.md');
      r.q('[data-testid=draft-toggle]').click();
      await r.settle();
      expect(r.q('[data-testid=draft-list]')).toBeNull();
    });

    it('差分: 保存済み → 作業中を編集エリアに出し、閉じると編集欄に戻る(追加は前なし、削除は後なし、名前の変更だけなら同じ内容)', async () => {
      const r = await withChanges();
      r.q('[data-testid=draft-toggle]').click();
      await r.settle();
      const diffBtn = (i: number) => r.qa('[data-testid=draft-diff]')[i].click();
      diffBtn(3);
      await r.settle();
      expect(r.q('[data-testid=diff-title]').textContent).toContain('AGENTS.md の未保存の変更');
      expect(r.q('[data-testid=config-diff]').textContent).toContain('保存済み → 編集中');
      expect(r.q('[data-testid=diff-restore]')).toBeNull();
      expect(r.c.diff()?.data).toEqual({ before: '# AGENTS', after: '編集後' });
      diffBtn(1);
      await r.settle();
      expect(r.c.diff()?.data).toEqual({ before: null, after: '' });
      diffBtn(2);
      await r.settle();
      expect(r.c.diff()?.data).toEqual({ before: '内容 .agents/skills/faq/z.md', after: null });
      diffBtn(0);
      await r.settle();
      expect(r.c.diff()?.data).toEqual({ before: '内容 .agents/skills/api/SKILL.md', after: '内容 .agents/skills/api/SKILL.md' });
      r.q<HTMLButtonElement>('[data-testid=diff-close]').click();
      await r.settle();
      expect(r.c.diff()).toBeNull();
      // 読み込みの失敗はエラーに出し、遅れて返った前の結果は捨てる
      admin['agentConfigFile'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: '読めない' } } }));
      diffBtn(0);
      await r.settle();
      expect(r.c.error()).toBe('読めない');
      let release!: (x: { content: string }) => void;
      admin['agentConfigFile'].mockImplementationOnce(() => new Promise((res) => (release = res)));
      const first = r.c.openDraftDiff(r.c.draft.changes()[2]);
      admin['agentConfigFile'].mockResolvedValueOnce({ content: '新' });
      await r.c.openDraftDiff(r.c.draft.changes()[3]);
      release({ content: '古い' });
      await first;
      expect(r.c.diff()?.path).toBe('AGENTS.md');
      expect(r.c.diff()?.data).toEqual({ before: '新', after: '編集後' });
    });

    it('元に戻す: 変更・追加・名前の変更・削除をそれぞれ保存済みの状態に戻し、開いていたファイルは読み直す(なくなれば閉じる)。差分も閉じる', async () => {
      const r = await withChanges();
      r.q('[data-testid=draft-toggle]').click();
      await r.settle();
      const revert = async (path: string) => {
        r.qa('[data-testid=draft-row]')
          .find((x) => x.textContent?.includes(path))!
          .querySelector<HTMLButtonElement>('[data-testid=draft-revert]')!
          .click();
        await r.settle();
      };
      await r.c.openFile('AGENTS.md');
      await r.c.openDraftDiff(r.c.draft.changes()[3]);
      await revert('AGENTS.md');
      expect(r.c.diff()).toBeNull();
      expect(r.c.content()).toBe('# AGENTS');
      expect(r.c.draft.changes().length).toBe(3);
      await r.c.openFile('.agents/skills/faq/new.md');
      await revert('new.md');
      expect(r.c.open()).toBeNull();
      await revert('z.md');
      await r.c.openFile('.agents/skills/api/NEW.md');
      await revert('NEW.md');
      expect(r.c.open()).toBe('.agents/skills/api/SKILL.md');
      expect(r.c.draft.changes()).toEqual([]);
      // 開いていないファイルを戻しても、開いているファイルはそのまま
      r.c.draft.remove('.agents/skills/faq/z.md');
      await r.c.revert(r.c.draft.changes()[0]);
      expect(r.c.open()).toBe('.agents/skills/api/SKILL.md');
    });

    it('すべて破棄: 確認して未保存の変更とメモを捨て、開いていたファイルは保存済みの内容で読み直す(新しいファイルは閉じる)。取り消せる', async () => {
      const r = await withChanges();
      r.c.draft.note.set('メモ');
      confirmSpy.mockReturnValueOnce(false);
      r.q<HTMLButtonElement>('[data-testid=draft-discard]').click();
      await r.settle();
      expect(r.c.draft.changes().length).toBe(4);
      expect(r.c.open()).toBe('.agents/skills/faq/new.md');
      r.q<HTMLButtonElement>('[data-testid=draft-discard]').click();
      await r.settle();
      expect(confirmSpy).toHaveBeenLastCalledWith('未保存の変更 4 件と、メモを破棄します。');
      expect(r.c.draft.changes()).toEqual([]);
      expect(r.c.draft.note()).toBe('');
      expect(r.c.open()).toBeNull();
      await r.c.openFile('AGENTS.md');
      await r.settle();
      r.c.onEdit('また編集');
      r.c.discardAll();
      await r.settle();
      expect(r.c.content()).toBe('# AGENTS');
      r.c.discardAll();
      expect(confirmSpy).toHaveBeenCalledTimes(3);
      // 差分を出していても閉じる
      r.c.onEdit('もう一度');
      await r.c.openDraftDiff(r.c.draft.changes()[0]);
      r.c.discardAll();
      expect(r.c.diff()).toBeNull();
    });

    it('未保存の変更を残したままブラウザを閉じようとすると警告する。変更がなければしない', async () => {
      const r = await create(AgentConfigComponent);
      const fire = () => {
        const e = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
      };
      expect(fire()).toBe(false);
      await r.c.openFile('AGENTS.md');
      r.c.onEdit('x');
      expect(fire()).toBe(true);
    });

    it('ツリー・開いているファイルの外でも、変更は別の画面を開き直しても残る(ルートのサービスが保つ)', async () => {
      const r = await withChanges();
      const draft = TestBed.inject(AgentConfigDraftService);
      expect(draft.changes().length).toBe(4);
      r.f.destroy();
      const again = await create(AgentConfigComponent);
      expect(again.c.draft.changes().length).toBe(4);
      expect(again.c.draft.marks().get('.agents/skills/faq/z.md')?.kind).toBe('deleted');
    });
  });

  describe('版のメモ', () => {
    it('メモを一覧に出す(長いときは title に全文)。メモのない版には出さない', async () => {
      admin['agentHistory'].mockResolvedValue({ items: [v(3, { latest: true, note: '長いメモ'.repeat(20) }), v(2)], total: 2 });
      const { qa } = await create(AgentConfigComponent);
      const notes = qa('[data-testid=history-note-text]');
      expect(notes.length).toBe(1);
      expect(notes[0].getAttribute('title')).toBe('長いメモ'.repeat(20));
    });

    it('メモを書く: 詳細から入力し、Enter・ボタンで保存。一覧のメモを差し替え、履歴は読み直さない。空で保存すると消える', async () => {
      const { c, q, qa, settle } = await create(AgentConfigComponent);
      qa('[data-testid=history-open]')[1].click();
      await settle();
      expect(q('[data-testid=history-note-edit]').textContent?.trim()).toBe('メモを書く');
      q('[data-testid=history-note-edit]').click();
      await settle();
      const input = () => q<HTMLInputElement>('[data-testid=history-note-input]');
      expect(input().value).toBe('');
      input().value = '  参照の整理  ';
      input().dispatchEvent(new Event('input'));
      admin['agentHistory'].mockClear();
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
      await settle();
      expect(admin['setAgentVersionNote']).not.toHaveBeenCalled();
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await settle();
      expect(admin['setAgentVersionNote']).toHaveBeenCalledWith(2, '  参照の整理  ');
      expect(c.items().find((x) => x.id === 2)?.note).toBe('参照の整理');
      expect(admin['agentHistory']).not.toHaveBeenCalled();
      expect(q('[data-testid=history-note-input]')).toBeNull();
      expect(qa('[data-testid=history-note-text]')[0].textContent).toBe('参照の整理');
      // 直す: 今のメモが入り、空で保存すると消える
      expect(q('[data-testid=history-note-edit]').textContent?.trim()).toBe('メモを直す');
      q('[data-testid=history-note-edit]').click();
      await settle();
      expect(input().value).toBe('参照の整理');
      input().value = '';
      input().dispatchEvent(new Event('input'));
      q('[data-testid=history-note-save]').click();
      await settle();
      expect(c.items().find((x) => x.id === 2)?.note).toBeNull();
    });

    it('Esc・取り消し・版を閉じると入力をやめる。保存の失敗は欄の下に出し、入力を保つ', async () => {
      const { q, qa, settle } = await create(AgentConfigComponent);
      qa('[data-testid=history-open]')[0].click();
      await settle();
      const start = async () => {
        q('[data-testid=history-note-edit]').click();
        await settle();
      };
      await start();
      q('[data-testid=history-note-input]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }));
      expect(q('[data-testid=history-note-input]')).not.toBeNull();
      q('[data-testid=history-note-input]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(q('[data-testid=history-note-input]')).toBeNull();
      await start();
      q('[data-testid=history-note-cancel]').click();
      await settle();
      expect(q('[data-testid=history-note-input]')).toBeNull();
      admin['setAgentVersionNote'].mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { error: { message: 'メモが長すぎます' } } }));
      await start();
      const input = q<HTMLInputElement>('[data-testid=history-note-input]');
      input.value = 'x';
      input.dispatchEvent(new Event('input'));
      q('[data-testid=history-note-save]').click();
      q('[data-testid=history-note-save]').click();
      await settle();
      expect(admin['setAgentVersionNote']).toHaveBeenCalledTimes(1);
      expect(q('[data-testid=history-note-error]').textContent).toContain('メモが長すぎます');
      expect(q<HTMLInputElement>('[data-testid=history-note-input]').value).toBe('x');
      qa('[data-testid=history-open]')[0].click();
      await settle();
      expect(q('[data-testid=history-detail]')).toBeNull();
    });
  });

  describe('任意の 2 つの版の比較', () => {
    const openVersion = async (i = 1) => {
      const r = await create(AgentConfigComponent);
      r.qa('[data-testid=history-open]')[i].click();
      await r.settle();
      return r;
    };
    const choose = async (r: Awaited<ReturnType<typeof create>>, value: string) => {
      const sel = r.q<HTMLSelectElement>('[data-testid=history-compare]');
      sel.value = value;
      sel.dispatchEvent(new Event('change'));
      await r.settle();
    };

    it('比べる版の選択肢は「直前の版」と、開いた版以外の版(最新は「現在」)', async () => {
      const { q } = await openVersion();
      const opts = [...q('[data-testid=history-compare]').querySelectorAll('option')].map((o) => o.textContent?.replace(/\s+/g, ' ').trim());
      expect(opts[0]).toBe('直前の版');
      expect(opts).toHaveLength(3);
      expect(opts).toContain('版 3(現在)');
      expect(opts.join()).not.toContain('版 2(');
      expect(q<HTMLSelectElement>('[data-testid=history-compare]').value).toBe('');
    });

    it('版を選ぶと 2 つの版の間で変わったファイルを出し、直前の版に戻すと元の一覧に戻る', async () => {
      const r = await openVersion();
      await choose(r, '3');
      expect(admin['agentHistoryCompare']).toHaveBeenCalledWith(2, 3);
      expect(r.q('[data-testid=history-compare-title]').textContent).toContain('版 2 → 版 3 で変わったファイル');
      expect(r.qa('[data-testid=history-file]').map((x) => x.textContent?.trim())).toEqual(['AGENTS.md']);
      expect(r.q<HTMLSelectElement>('[data-testid=history-compare]').value).toBe('3');
      await choose(r, '');
      expect(r.q('[data-testid=history-compare-title]')).toBeNull();
      expect(r.qa('[data-testid=history-file]').map((x) => x.textContent?.trim())).toEqual(['.agents/skills/faq/references/a.md']);
    });

    it('読み込み中は案内を出し、違いがなければ「違いはありません」', async () => {
      let done!: (x: unknown) => void;
      admin['agentHistoryCompare'].mockReturnValueOnce(new Promise((res) => (done = res)));
      const r = await openVersion();
      await choose(r, '3');
      expect(r.q('[data-testid=history-detail]').textContent).toContain('読み込み中…');
      done({ from: 2, to: 3, changes: [] });
      await r.settle();
      expect(r.q('[data-testid=history-compare-empty]').textContent).toContain('違いはありません');
    });

    it('ファイルを押すと 2 つの版の差分を出し、開いた版に戻せる(確認つき)', async () => {
      const r = await openVersion();
      await choose(r, '3');
      r.q<HTMLButtonElement>('[data-testid=history-file]').click();
      await r.settle();
      expect(admin['agentHistoryCompareFile']).toHaveBeenCalledWith(2, 3, 'AGENTS.md');
      expect(r.q('[data-testid=diff-title]').textContent).toContain('版 2 → 版 3 の AGENTS.md');
      expect(r.q('[data-testid=diff-compare-note]').textContent).toContain('版 2 を開いて比べています');
      expect(r.q('[data-testid=diff-restore]').textContent).toContain('このファイルを版 2 に戻す');
      r.q<HTMLButtonElement>('[data-testid=diff-restore]').click();
      await r.settle();
      await r.settle();
      expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(2, 3, { path: 'AGENTS.md' });
      expect(r.c.comparison()).toBeNull();
      expect(r.c.diff()).toBeNull();
    });

    it('削除されたファイルでも、開いた版に中身があれば戻せる。なければ戻すボタンを出さない。最新の版を開いているときも出さない', async () => {
      const r = await openVersion();
      const older = v(2);
      const cmp = { version: 2, other: 3, from: 2, to: 3, changes: [] };
      // 開いた版(古い方)にファイルがあり、新しい方で削除された
      admin['agentHistoryCompareFile'].mockResolvedValueOnce({ from: 2, to: 3, before: 'A\n', after: null });
      await r.c.openCompared(older, cmp, { path: 'AGENTS.md', kind: 'deleted' });
      await r.settle();
      expect(r.q('[data-testid=diff-restore]')).not.toBeNull();
      // 開いた版(古い方)にファイルがなかった
      admin['agentHistoryCompareFile'].mockResolvedValueOnce({ from: 2, to: 3, before: null, after: 'B\n' });
      await r.c.openCompared(older, cmp, { path: 'AGENTS.md', kind: 'added' });
      await r.settle();
      expect(r.q('[data-testid=diff-restore]')).toBeNull();
      // 開いた版が新しい方で、そこにファイルがなかった
      admin['agentHistoryCompareFile'].mockResolvedValueOnce({ from: 2, to: 3, before: 'A\n', after: null });
      await r.c.openCompared(v(3), { ...cmp, version: 3, other: 2 }, { path: 'AGENTS.md', kind: 'deleted' });
      await r.settle();
      expect(r.q('[data-testid=diff-restore]')).toBeNull();
      // 開いた版が新しい方で、そこにファイルがある
      admin['agentHistoryCompareFile'].mockResolvedValueOnce({ from: 2, to: 3, before: null, after: 'B\n' });
      await r.c.openCompared(v(4), { ...cmp, version: 4, other: 2, to: 4 }, { path: 'AGENTS.md', kind: 'added' });
      await r.settle();
      expect(r.q('[data-testid=diff-restore]')).not.toBeNull();
      // 最新の版を開いているときは戻すものがない
      admin['agentHistoryCompareFile'].mockResolvedValueOnce({ from: 2, to: 3, before: 'A\n', after: 'B\n' });
      await r.c.openCompared(v(3, { latest: true }), { ...cmp, version: 3, other: 2 }, { path: 'AGENTS.md', kind: 'modified' });
      await r.settle();
      expect(r.q('[data-testid=diff-restore]')).toBeNull();
    });

    it('削除の差分を比べたファイルの確認文は「削除する前」ではなく版の内容に戻す', async () => {
      const { c } = await create(AgentConfigComponent);
      admin['agentHistoryCompareFile'].mockResolvedValueOnce({ from: 2, to: 3, before: 'A\n', after: null });
      await c.openCompared(v(2), { version: 2, other: 3, from: 2, to: 3, changes: [] }, { path: 'AGENTS.md', kind: 'deleted' });
      await c.restoreDiffFile();
      expect(confirmSpy).toHaveBeenLastCalledWith('AGENTS.md を版 2 の内容に戻します。今の内容は履歴に残ります。');
    });

    it('版を閉じる・開き直すと比べていた状態を解き、開いていた差分も閉じる', async () => {
      const r = await openVersion();
      await choose(r, '3');
      r.q<HTMLButtonElement>('[data-testid=history-file]').click();
      await r.settle();
      expect(r.c.diff()?.compare).toBeTruthy();
      r.qa('[data-testid=history-open]')[1].click();
      await r.settle();
      expect(r.c.comparison()).toBeNull();
      expect(r.c.diff()).toBeNull();
      expect(r.q('[data-testid=history-detail]')).toBeNull();
    });

    it('選び直すと古い差分を閉じる。通常の差分は閉じない', async () => {
      const r = await openVersion();
      await choose(r, '3');
      r.q<HTMLButtonElement>('[data-testid=history-file]').click();
      await r.settle();
      await choose(r, '');
      expect(r.c.diff()).toBeNull();
      await r.c.openDiff(v(2), v(2).changes[0]);
      await r.c.compare(v(2), 3);
      expect(r.c.diff()).not.toBeNull();
    });

    it('読み込みに失敗したらエラーを出して比べる前に戻す。遅れて返った前の結果は捨てる', async () => {
      const r = await openVersion();
      let fail!: (e: unknown) => void;
      admin['agentHistoryCompare'].mockReturnValueOnce(new Promise((_, rej) => (fail = rej)));
      await choose(r, '3');
      fail(new Error('失敗'));
      await r.settle();
      expect(r.c.error()).toBe('失敗');
      expect(r.c.comparison()).toBeNull();
      expect(r.q<HTMLSelectElement>('[data-testid=history-compare]').value).toBe('');

      let first!: (x: unknown) => void;
      admin['agentHistoryCompare'].mockReturnValueOnce(new Promise((res) => (first = res)));
      const p = r.c.compare(v(2), 3);
      await r.c.compare(v(2), null);
      first({ from: 2, to: 3, changes: [] });
      await p;
      expect(r.c.comparison()).toBeNull();
      // 遅れた失敗も無視する
      let late!: (e: unknown) => void;
      admin['agentHistoryCompare'].mockReturnValueOnce(new Promise((_, rej) => (late = rej)));
      r.c.error.set('');
      const p2 = r.c.compare(v(2), 3);
      await r.c.compare(v(2), null);
      late(new Error('遅れた失敗'));
      await p2;
      expect(r.c.error()).toBe('');
    });

    it('差分の読み込みの失敗はエラーに出し、遅れて返った前のファイルの結果は捨てる', async () => {
      const { c } = await create(AgentConfigComponent);
      const cmp = { version: 2, other: 3, from: 2, to: 3, changes: [] };
      admin['agentHistoryCompareFile'].mockRejectedValueOnce(new Error('差分の失敗'));
      await c.openCompared(v(2), cmp, { path: 'AGENTS.md', kind: 'modified' });
      expect(c.error()).toBe('差分の失敗');
      let first!: (x: unknown) => void;
      admin['agentHistoryCompareFile'].mockReturnValueOnce(new Promise((res) => (first = res)));
      const p = c.openCompared(v(2), cmp, { path: 'a.md', kind: 'modified' });
      c.closeDiff();
      first({ from: 2, to: 3, before: 'x', after: 'y' });
      await p;
      expect(c.diff()).toBeNull();
      c.error.set('');
      let late!: (e: unknown) => void;
      admin['agentHistoryCompareFile'].mockReturnValueOnce(new Promise((_, rej) => (late = rej)));
      const p2 = c.openCompared(v(2), cmp, { path: 'a.md', kind: 'modified' });
      c.closeDiff();
      late(new Error('遅れた'));
      await p2;
      expect(c.error()).toBe('');
    });
  });

  describe('履歴・差分・戻す', () => {
    it('版を押すと変わったファイルと戻すボタンが出て、もう一度押すと閉じる。続きを読み込める', async () => {
      admin['agentHistory'].mockResolvedValueOnce({
        items: [
          v(5, { latest: true, action: 'skill_deleted', detail: { name: 'old' }, changes: [{ path: '.agents/skills/old/SKILL.md', kind: 'deleted' }] }),
          v(4, { changes: [] }),
        ],
        total: 3,
      });
      const { q, qa, settle, c } = await create(AgentConfigComponent);
      const open = (i: number) => qa('[data-testid=history-open]')[i];
      expect(open(0).textContent).toContain('SKILL「old」を削除');
      expect(open(0).textContent).toContain('管理者 ・ 1 ファイル');
      open(0).click();
      await settle();
      expect(open(0).getAttribute('aria-expanded')).toBe('true');
      expect(q('[data-testid=history-kind]').textContent).toBe('削除');
      expect(q('[data-testid=history-restore]')).toBeNull();
      expect(q('[data-testid=history-restore-skill]')).not.toBeNull();
      open(1).click();
      await settle();
      expect(qa('[data-testid=history-detail]').length).toBe(1);
      expect(q('[data-testid=history-detail]').textContent).toContain('変わったファイルはありません');
      expect(q('[data-testid=history-restore]')).not.toBeNull();
      open(1).click();
      await settle();
      expect(q('[data-testid=history-detail]')).toBeNull();
      admin['agentHistory'].mockResolvedValueOnce({ items: [v(4), v(3)], total: 3 });
      q<HTMLButtonElement>('[data-testid=history-more]').click();
      await settle();
      expect(admin['agentHistory']).toHaveBeenLastCalledWith(50, 2);
      expect(qa('[data-testid=history-row]').length).toBe(3);
      expect(q('[data-testid=history-more]')).toBeNull();
      admin['agentHistory'].mockRejectedValueOnce(new HttpErrorResponse({ status: 500, error: { error: { message: '続きの失敗' } } }));
      await c.more();
      expect(c.error()).toBe('続きの失敗');
    });

    it('ファイルを押すと編集エリアに差分を出し、編集欄の内容を保つ。差分を閉じると戻る', async () => {
      const { q, qa, settle, c } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/faq/references/a.md');
      c.content.set('編集中');
      await settle();
      qa('[data-testid=history-open]')[1].click();
      await settle();
      q<HTMLButtonElement>('[data-testid=history-file]').click();
      await settle();
      expect(admin['agentHistoryFile']).toHaveBeenCalledWith(2, '.agents/skills/faq/references/a.md');
      expect(q('[data-testid=diff-title]').textContent).toBe('版 2 の .agents/skills/faq/references/a.md');
      expect(q('[data-testid=config-diff]').textContent).toContain('SKILL「faq」の references/a.md を保存');
      expect(q('[data-testid=diff-restore]').textContent).toBe('このファイルをこの版に戻す');
      expect(q('[data-testid=history-file]').getAttribute('aria-current')).toBe('true');
      expect(q('.config-edit').hidden).toBe(true);
      expect(q('app-diff-view')).not.toBeNull();
      q<HTMLButtonElement>('[data-testid=diff-close]').click();
      await settle();
      expect(q('[data-testid=config-diff]')).toBeNull();
      expect(q<HTMLTextAreaElement>('[data-testid=config-content]').value).toBe('編集中');
      // 差分を出している間に開いているファイルを押すと、編集欄に戻る
      await c.openDiff(v(2), v(2).changes[0]);
      await c.openFile('.agents/skills/faq/references/a.md');
      expect(c.diff()).toBeNull();
      expect(c.content()).toBe('内容 .agents/skills/faq/references/a.md');
    });

    it('差分: 最新の版は戻すボタンを出さず、削除のファイルは削除前に戻す。読み込み中・古い応答・失敗', async () => {
      let release!: (x: unknown) => void;
      admin['agentHistoryFile'].mockImplementationOnce(() => new Promise((r) => (release = r)));
      const { q, settle, c } = await create(AgentConfigComponent);
      const p = c.openDiff(v(3, { latest: true }), { path: 'AGENTS.md', kind: 'modified' });
      await settle();
      expect(q('[data-testid=config-diff]').textContent).toContain('読み込み中');
      expect(q('[data-testid=diff-restore]')).toBeNull();
      await c.openDiff(v(2), { path: 'AGENTS.md', kind: 'deleted' });
      release({ before: 'old', after: 'old' });
      await p;
      await settle();
      expect(c.diff()?.version.id).toBe(2);
      expect(q('[data-testid=diff-restore]').textContent).toBe('このファイルを削除前に戻す');
      await c.openDiff(v(1, { previous: null }), { path: 'AGENTS.md', kind: 'deleted' });
      await settle();
      expect(q('[data-testid=diff-restore]')).toBeNull();
      admin['agentHistoryFile'].mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: { error: { message: '差分の失敗' } } }));
      await c.openDiff(v(2), v(2).changes[0]);
      expect(c.error()).toBe('差分の失敗');
      let late!: (x: unknown) => void;
      admin['agentHistoryFile'].mockImplementationOnce(() => new Promise((_r, j) => (late = j)));
      const q2 = c.openDiff(v(2), v(2).changes[0]);
      c.closeDiff();
      c.error.set('');
      late(new Error('遅れた失敗'));
      await q2;
      expect(c.error()).toBe('');
    });

    it('ファイルを戻す: 確認(保存していない内容の注意)・最新の版を base に送り、開いているファイルを読み直す', async () => {
      const { c } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/faq/references/a.md');
      c.onEdit('編集中');
      await c.openDiff(v(2), v(2).changes[0]);
      confirmSpy.mockReturnValueOnce(false);
      await c.restoreDiffFile();
      expect(admin['restoreAgentVersion']).not.toHaveBeenCalled();
      expect(confirmSpy).toHaveBeenLastCalledWith(
        '.agents/skills/faq/references/a.md を版 2 の内容に戻します。未保存の変更 1 件は破棄されます。今の内容は履歴に残ります。',
      );
      admin['agentHistory'].mockClear();
      await c.restoreDiffFile();
      expect(admin['agentHistory']).toHaveBeenCalledWith(1, 0);
      expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(2, 3, { path: '.agents/skills/faq/references/a.md' });
      expect(c.message()).toBe('.agents/skills/faq/references/a.md を版 2 の内容に戻しました');
      expect(c.diff()).toBeNull();
      expect(c.content()).toBe('内容 .agents/skills/faq/references/a.md');
    });

    it('削除前に戻す: previous の版を送る。開いていないファイルなら注意を出さない', async () => {
      const { c } = await create(AgentConfigComponent);
      await c.openDiff(v(5, { previous: 4 }), { path: '.agents/skills/faq/gone.md', kind: 'deleted' });
      await c.restoreDiffFile();
      expect(confirmSpy).toHaveBeenLastCalledWith('.agents/skills/faq/gone.md を、削除する前(版 4)の内容に戻します。今の内容は履歴に残ります。');
      expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(4, 3, { path: '.agents/skills/faq/gone.md' });
    });

    it('全体を戻す: 開いていたファイルがなくなったら閉じる。変わらなければその旨を出す', async () => {
      const { c, q, qa, settle } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/faq/z.md');
      c.onEdit('編集中');
      admin['agentConfigTree'].mockResolvedValue(tree({ files: tree().files.filter((f) => !f.path.endsWith('z.md')) }));
      qa('[data-testid=history-open]')[1].click();
      await settle();
      q<HTMLButtonElement>('[data-testid=history-restore]').click();
      await settle();
      await settle();
      expect(confirmSpy).toHaveBeenLastCalledWith(
        '指示ファイルとすべての SKILL を版 2 の状態に戻します。この版より後のすべてのファイルの変更が取り消されます。未保存の変更 1 件は破棄されます。今の内容は履歴に残ります。',
      );
      expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(2, 3, {});
      expect(c.open()).toBeNull();
      admin['restoreAgentVersion'].mockResolvedValueOnce(null);
      await c.restoreAll(v(2));
      expect(c.message()).toBe('今の内容と同じため、変更はありません');
      confirmSpy.mockReturnValueOnce(false);
      admin['restoreAgentVersion'].mockClear();
      await c.restoreAll(v(2));
      expect(admin['restoreAgentVersion']).not.toHaveBeenCalled();
    });

    it('SKILL を削除前に戻す: previous の版を skill で送る', async () => {
      const { c } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/faq/SKILL.md');
      c.onEdit('編集中');
      const del = v(6, { action: 'skill_deleted', detail: { name: 'faq' }, previous: 5 });
      confirmSpy.mockReturnValueOnce(false);
      await c.restoreSkill(del);
      expect(admin['restoreAgentVersion']).not.toHaveBeenCalled();
      expect(confirmSpy).toHaveBeenLastCalledWith(
        'SKILL「faq」を、削除する前(版 5)の内容に戻します。未保存の変更 1 件は破棄されます。今の内容は履歴に残ります。',
      );
      await c.restoreSkill({ ...del, detail: { name: 'other' } });
      expect(confirmSpy).toHaveBeenLastCalledWith(
        'SKILL「other」を、削除する前(版 5)の内容に戻します。未保存の変更 1 件は破棄されます。今の内容は履歴に残ります。',
      );
      expect(admin['restoreAgentVersion']).toHaveBeenCalledWith(5, 3, { skill: 'other' });
      expect(c.message()).toBe('SKILL「other」を版 5 の内容に戻しました');
    });

    it('戻す前にほかの変更があれば(409)履歴を読み直して促し、400 はそのエラーを出す', async () => {
      const { c } = await create(AgentConfigComponent);
      admin['restoreAgentVersion'].mockRejectedValueOnce(new HttpErrorResponse({ status: 409, error: { error: { message: 'conflict' } } }));
      admin['agentHistory'].mockClear();
      await c.restoreAll(v(2));
      expect(c.error()).toBe('ほかの変更が先に保存されました。履歴を読み直したので、もう一度戻してください');
      expect(admin['agentHistory']).toHaveBeenLastCalledWith(50, 0);
      admin['restoreAgentVersion'].mockRejectedValueOnce(
        new HttpErrorResponse({ status: 400, error: { error: { message: '設定されていない環境変数のプレースホルダがあるため戻せません: AGENTS.md' } } }),
      );
      await c.restoreAll(v(2));
      expect(c.error()).toContain('戻せません: AGENTS.md');
      expect(c.busy()).toBe(false);
    });
  });

  describe('同時編集の警告', () => {
    const newer = v(4, { latest: true, userName: '佐藤', previous: 3 });
    const others = (cmp: Array<{ path: string; kind: string }>) => {
      admin['agentHistory'].mockResolvedValue({ items: [newer, v(3), v(2)], total: 4 });
      admin['agentHistoryCompare'].mockResolvedValue({ from: 3, to: 4, changes: cmp });
    };

    it('最新の版を作業の元にし、保存はその版を基準に送る。履歴を読み直しても元は変わらない', async () => {
      const { c, settle } = await create(AgentConfigComponent);
      expect(c.draft.base()).toBe(3);
      await c.openFile('AGENTS.md');
      c.onEdit('x');
      await settle();
      await c['loadHistory']();
      admin['agentHistory'].mockResolvedValue({ items: [newer], total: 4 });
      await c['loadHistory']();
      expect(c.draft.base()).toBe(3);
      await c.commit();
      expect(admin['commitAgentConfig']).toHaveBeenCalledWith(3, [{ path: 'AGENTS.md', content: 'x' }], '');
    });

    it('新しい版がなければ何もしない。確かめに失敗しても何も言わない', async () => {
      const { c } = await create(AgentConfigComponent);
      admin['agentHistoryCompare'].mockClear();
      await c.checkLatest();
      expect(c.message()).toBe('');
      expect(c.conflict()).toBeNull();
      admin['agentHistory'].mockRejectedValueOnce(new Error('x'));
      await c.checkLatest();
      expect(c.error()).toBe('');
      admin['agentHistory'].mockResolvedValueOnce({ items: [], total: 0 });
      await c.checkLatest();
      expect(admin['agentHistoryCompare']).not.toHaveBeenCalled();
    });

    it('未保存の変更がなければ読み直して知らせる', async () => {
      const { c } = await create(AgentConfigComponent);
      others([{ path: 'AGENTS.md', kind: 'modified' }]);
      admin['agentConfigTree'].mockClear();
      await c.checkLatest();
      expect(admin['agentConfigTree']).toHaveBeenCalled();
      expect(admin['agentHistoryCompare']).not.toHaveBeenCalled();
      expect(c.draft.base()).toBe(4);
      expect(c.message()).toBe('ほかの画面で保存された版 4 を読み込みました');
    });

    it('重ならなければ取り込み、未保存の変更を保つ(開いているファイルは読み直す)', async () => {
      const { c, settle } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/api/SKILL.md');
      await c.openFile('AGENTS.md');
      c.onEdit('x');
      await settle();
      others([{ path: '.agents/skills/new/SKILL.md', kind: 'added' }]);
      admin['agentConfigTree'].mockResolvedValue(tree({ files: [...tree().files, { path: '.agents/skills/new/SKILL.md', skill: 'new' }] }));
      await c.checkLatest();
      expect(admin['agentHistoryCompare']).toHaveBeenCalledWith(3, 4);
      expect(c.conflict()).toBeNull();
      expect(c.draft.base()).toBe(4);
      expect(c.draft.entry('.agents/skills/new/SKILL.md')).toEqual({ from: '.agents/skills/new/SKILL.md', content: null });
      expect(c.draft.changes().length).toBe(1);
      expect(c.message()).toBe('ほかの画面で保存された版 4 を取り込みました');
      expect(c.content()).toBe('x');
    });

    it('取り込んで、開いていたファイルがなくなっていたら閉じる。差分を出している間は開き直さない', async () => {
      const { c, settle } = await create(AgentConfigComponent);
      await c.openFile('.agents/skills/api/SKILL.md');
      c.onEdit('y');
      await c.openFile('AGENTS.md');
      c.onEdit('x');
      await settle();
      await c.openFile('.agents/skills/api/SKILL.md');
      others([{ path: '.agents/skills/api/SKILL.md', kind: 'deleted' }]);
      admin['agentConfigTree'].mockResolvedValue(tree({ files: tree().files.filter((f) => f.skill !== 'api') }));
      await c.checkLatest();
      expect(c.conflict()?.paths).toEqual(['.agents/skills/api/SKILL.md']);
      expect(c.draft.entry('.agents/skills/api/SKILL.md')).toEqual({ from: null, content: 'y' });
      c.draft.clear();
      admin['agentConfigFile'].mockClear();
      c.diff.set({ version: newer, path: 'AGENTS.md', kind: 'modified', data: null, action: '' });
      await c['reopenCurrent']();
      expect(admin['agentConfigFile']).not.toHaveBeenCalled();
      c.diff.set(null);
      c.draft.entry = () => undefined;
      await c['reopenCurrent']();
      expect(c.open()).toBeNull();
    });

    it('重なるときは警告を出して保存を止める。ファイルを押すと差分、承知すれば保存できる', async () => {
      const { c, q, settle } = await create(AgentConfigComponent);
      await c.openFile('AGENTS.md');
      c.onEdit('x');
      await settle();
      others([{ path: 'AGENTS.md', kind: 'modified' }]);
      await c.checkLatest();
      await settle();
      expect(c.conflict()?.paths).toEqual(['AGENTS.md']);
      expect(c.draft.base()).toBe(3);
      const box = q('[data-testid=draft-conflict]');
      expect(box.textContent).toContain('ほかの画面で版 4 が保存されました(佐藤・12-15');
      expect(box.textContent).toContain('重なるファイル: AGENTS.md');
      expect((q('[data-testid=draft-save]') as HTMLButtonElement).disabled).toBe(true);
      await c.commit();
      expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
      // 同じ版でもう一度確かめても、やり直さない
      admin['agentHistoryCompare'].mockClear();
      await c.checkLatest();
      expect(admin['agentHistoryCompare']).not.toHaveBeenCalled();
      // 差分
      q('[data-testid=conflict-file]').click();
      await settle();
      expect(admin['agentHistoryCompareFile']).toHaveBeenCalledWith(3, 4, 'AGENTS.md');
      expect(q('[data-testid=diff-title]').textContent).toContain('版 3 → 版 4');
      expect(q('[data-testid=diff-restore]')).toBeNull();
      // 承知して続ける
      q('[data-testid=conflict-continue]').click();
      await settle();
      expect(c.conflict()).toBeNull();
      expect(c.diff()).toBeNull();
      expect(c.draft.base()).toBe(4);
      expect(q('[data-testid=draft-conflict]')).toBeNull();
      await c.commit();
      expect(admin['commitAgentConfig']).toHaveBeenCalledWith(4, [{ path: 'AGENTS.md', content: 'x' }], '');
    });

    it('名前を変えたファイルの元のパスとも重なりを調べ、Enter でも保存しない。差分を読めなければエラー', async () => {
      const { c, q, settle } = await create(AgentConfigComponent);
      c.draft.rename('.agents/skills/faq/z.md', '.agents/skills/faq/zz.md');
      others([{ path: '.agents/skills/faq/z.md', kind: 'modified' }]);
      await c.checkLatest();
      await settle();
      expect(c.conflict()?.paths).toEqual(['.agents/skills/faq/z.md']);
      (q('[data-testid=draft-note]') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(admin['commitAgentConfig']).not.toHaveBeenCalled();
      admin['agentHistoryCompareFile'].mockRejectedValueOnce(new Error('読めない'));
      await c.openConflictFile('.agents/skills/faq/z.md');
      expect(c.error()).toBe('読めない');
      c.conflict.set(null);
      await c.openConflictFile('AGENTS.md');
      c.continueAnyway();
    });

    it('作業の元の版が履歴から消えているときは、すべて重なるとする', async () => {
      const { c } = await create(AgentConfigComponent);
      c.draft.rename('.agents/skills/faq/z.md', '.agents/skills/faq/zz.md');
      others([]);
      admin['agentHistoryCompare'].mockRejectedValue(new HttpErrorResponse({ status: 404 }));
      await c.checkLatest();
      expect(c.conflict()?.paths).toEqual(['.agents/skills/faq/zz.md']);
    });

    it('未保存の変更がなくなったら(破棄・元に戻す)警告を消して、相手の版を作業の元にする', async () => {
      const { c, settle } = await create(AgentConfigComponent);
      c.draft.rename('.agents/skills/faq/z.md', '.agents/skills/faq/zz.md');
      others([{ path: '.agents/skills/faq/z.md', kind: 'modified' }]);
      await c.checkLatest();
      expect(c.conflict()).not.toBeNull();
      c.discardAll();
      await settle();
      expect(c.conflict()).toBeNull();
      expect(c.draft.base()).toBe(4);
    });

    it('保存が 409 なら確かめ直す: 重ならなければ取り込んで促し、重なれば警告、変わっていなければ従来の案内', async () => {
      const { c, settle } = await create(AgentConfigComponent);
      await c.openFile('AGENTS.md');
      c.onEdit('x');
      await settle();
      others([{ path: 'other.md', kind: 'added' }]);
      admin['commitAgentConfig'].mockRejectedValueOnce(new HttpErrorResponse({ status: 409 }));
      await c.commit();
      expect(c.draftError()).toBe('ほかの画面の変更を取り込みました。もう一度「変更を保存」を押してください');
      expect(c.draft.base()).toBe(4);
      expect(c.saving()).toBe(false);
      // 重なる
      admin['agentHistory'].mockResolvedValue({ items: [v(5, { latest: true }), newer], total: 5 });
      admin['agentHistoryCompare'].mockResolvedValue({ from: 4, to: 5, changes: [{ path: 'AGENTS.md', kind: 'modified' }] });
      admin['commitAgentConfig'].mockRejectedValueOnce(new HttpErrorResponse({ status: 409 }));
      await c.commit();
      expect(c.conflict()?.version.id).toBe(5);
      expect(c.draftError()).toBe('');
      c.continueAnyway();
      // 確かめても新しい版がない
      admin['commitAgentConfig'].mockRejectedValueOnce(new HttpErrorResponse({ status: 409 }));
      await c.commit();
      expect(c.draftError()).toContain('ほかの管理者の変更が先に保存されています');
    });

    it('30 秒ごとと画面に戻ったときに確かめ、破棄で止める。保存中・確かめ中は重ねない', async () => {
      vi.useFakeTimers();
      try {
        const f = TestBed.createComponent(AgentConfigComponent);
        const c = f.componentInstance;
        await vi.advanceTimersByTimeAsync(0);
        const spy = vi.spyOn(c, 'checkLatest');
        await vi.advanceTimersByTimeAsync(30_000);
        expect(spy).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event('focus'));
        expect(spy).toHaveBeenCalledTimes(2);
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(spy).toHaveBeenCalledTimes(2);
        c.saving.set(true);
        admin['agentHistory'].mockClear();
        await c.checkLatest();
        expect(admin['agentHistory']).not.toHaveBeenCalled();
        c.saving.set(false);
        f.destroy();
        await vi.advanceTimersByTimeAsync(60_000);
        window.dispatchEvent(new Event('focus'));
        expect(spy).toHaveBeenCalledTimes(3);
      } finally {
        vi.restoreAllMocks();
        vi.useRealTimers();
      }
    });
  });
});
