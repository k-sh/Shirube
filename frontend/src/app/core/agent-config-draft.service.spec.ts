import { TestBed } from '@angular/core/testing';
import { checkMove, checkNewFile, checkNewSkill } from '../pages/admin/config-draft-rules';
import { AgentConfigDraftService } from './agent-config-draft.service';

const FILES = ['AGENTS.md', '.agents/skills/a/SKILL.md', '.agents/skills/a/r/x.md', '.agents/skills/a/r/y.md'];

describe('AgentConfigDraftService', () => {
  let d: AgentConfigDraftService;
  beforeEach(() => {
    d = TestBed.inject(AgentConfigDraftService);
    d.start(FILES);
  });

  it('始めは変更なし。変更があるうちは start で作業中のファイルを作り直さない。clear でメモごと戻す', () => {
    expect(d.changes()).toEqual([]);
    expect(d.files()).toEqual([...FILES].sort());
    d.edit('AGENTS.md', 'x', '# A');
    d.note.set('メモ');
    d.start(FILES);
    expect(d.changes().length).toBe(1);
    expect(d.entry('AGENTS.md')?.content).toBe('x');
    d.clear();
    expect(d.changes()).toEqual([]);
    expect(d.note()).toBe('');
  });

  it('編集は元の内容に戻せば変更なし。存在しないパスは無視', () => {
    d.edit('AGENTS.md', 'x', '# A');
    expect(d.changes()).toEqual([{ kind: 'modified', path: 'AGENTS.md', from: 'AGENTS.md', edited: true }]);
    d.edit('AGENTS.md', '# A', '# A');
    expect(d.changes()).toEqual([]);
    d.edit('none.md', 'x', null);
    expect(d.changes()).toEqual([]);
  });

  it('追加・削除・名前の変更を変更として数え、toChanges に出す。削除したパスに作り直すと置き換えになる', () => {
    d.add('.agents/skills/a/new.md', '新');
    d.remove('.agents/skills/a/r');
    d.rename('.agents/skills/a/SKILL.md', '.agents/skills/b/SKILL.md');
    expect(d.changes().map((c) => `${c.kind}:${c.path}`)).toEqual(
      ['renamed:.agents/skills/b/SKILL.md', 'added:.agents/skills/a/new.md', 'deleted:.agents/skills/a/r/x.md', 'deleted:.agents/skills/a/r/y.md'].sort(
        (p, q) => (p.split(':')[1] < q.split(':')[1] ? -1 : 1),
      ),
    );
    expect(d.deleted()).toEqual(['.agents/skills/a/r/x.md', '.agents/skills/a/r/y.md']);
    expect(d.toChanges()).toEqual([
      { path: '.agents/skills/a/new.md', content: '新' },
      { path: '.agents/skills/b/SKILL.md', from: '.agents/skills/a/SKILL.md' },
      { path: '.agents/skills/a/SKILL.md', deleted: true },
      { path: '.agents/skills/a/r/x.md', deleted: true },
      { path: '.agents/skills/a/r/y.md', deleted: true },
    ]);
    d.add('.agents/skills/a/r/x.md', '置換');
    expect(d.marks().get('.agents/skills/a/r/x.md')?.kind).toBe('modified');
    // 名前の変更で空いたパスに新しく作ると、別のファイルとして追加
    d.add('.agents/skills/a/SKILL.md', '別');
    expect(d.marks().get('.agents/skills/a/SKILL.md')?.kind).toBe('added');
  });

  it('仮適用の目印: focus と feedbackIds は clear で feedbackIds だけ空にする', () => {
    d.focus.set({ path: 'AGENTS.md', message: 'm' });
    d.feedbackIds.set([1, 2]);
    d.clear();
    expect(d.feedbackIds()).toEqual([]);
    expect(d.focus()).toEqual({ path: 'AGENTS.md', message: 'm' });
  });

  it('元に戻す: 追加・変更・名前の変更・削除。元のパスが塞がっていれば戻せない', () => {
    d.add('n.md', '1');
    d.edit('AGENTS.md', 'x', '# A');
    d.rename('.agents/skills/a/r/x.md', '.agents/skills/a/r/z.md');
    d.remove('.agents/skills/a/r/y.md');
    for (const c of d.changes()) expect(d.revert(c)).toBe(true);
    expect(d.changes()).toEqual([]);
    d.rename('.agents/skills/a/r/x.md', '.agents/skills/a/r/z.md');
    d.add('.agents/skills/a/r/x.md', '新');
    d.rename('.agents/skills/a/r/x.md', '.agents/skills/a/r/x.md');
    const moved = d.marks().get('.agents/skills/a/r/z.md')!;
    expect(d.revert({ ...moved, kind: 'renamed' })).toBe(false);
  });

  it('未保存の変更があっても、保存済みの一覧の変化を取り込む(増えたファイルは変更なし・減ったファイルは除く。内容を変えたものは新しいファイルにする)', () => {
    d.edit('.agents/skills/a/r/x.md', 'x2', 'x');
    d.edit('AGENTS.md', 'a2', '# A');
    d.rename('.agents/skills/a/r/y.md', '.agents/skills/a/r/z.md');
    d.start(['AGENTS.md', '.agents/skills/a/SKILL.md', '.agents/skills/b/SKILL.md']);
    expect(d.entry('.agents/skills/b/SKILL.md')).toEqual({ from: '.agents/skills/b/SKILL.md', content: null });
    expect(d.entry('.agents/skills/a/r/x.md')).toEqual({ from: null, content: 'x2' });
    expect(d.entry('.agents/skills/a/r/z.md')).toBeUndefined();
    expect(d.entry('.agents/skills/a/r/y.md')).toBeUndefined();
    expect(d.changes().map((c) => `${c.kind}:${c.path}`)).toEqual(['added:.agents/skills/a/r/x.md', 'modified:AGENTS.md']);
  });

  it('作業の元の版は最初は null', () => {
    expect(d.base()).toBeNull();
    d.base.set(3);
    expect(d.base()).toBe(3);
  });
});

describe('config-draft-rules', () => {
  const dir = '.agents/skills';
  it('新しい SKILL', () => {
    expect(checkNewSkill('new', dir, FILES)).toBeNull();
    expect(checkNewSkill('Bad Name', dir, FILES)).toContain('小文字');
    expect(checkNewSkill('a', dir, FILES)).toContain('既にあります');
  });
  it('新しいファイル', () => {
    expect(checkNewFile(`${dir}/a`, 'n.md', FILES)).toBeNull();
    expect(checkNewFile(`${dir}/a`, 'r', FILES)).toContain('フォルダ');
    expect(checkNewFile(`${dir}/a`, 'SKILL.md/x', FILES)).toContain('ファイルのため');
    expect(checkNewFile(`${dir}/a`, '../x', FILES)).toContain('正しくありません');
    expect(checkNewFile(`${dir}/a`, 'x'.repeat(600), FILES)).toContain('長すぎます');
  });
  it('名前の変更の移し先', () => {
    expect(checkMove(`${dir}/a`, `${dir}/b`, 'skill', dir, 'a', FILES)).toBeNull();
    expect(checkMove(`${dir}/a`, `${dir}/B`, 'skill', dir, 'a', FILES)).toContain('小文字');
    expect(checkMove(`${dir}/a/r/x.md`, `${dir}/b/x.md`, 'file', dir, 'a', FILES)).toContain('ほかの SKILL');
    expect(checkMove(`${dir}/a/r/x.md`, `${dir}/a/SKILL.md`, 'file', dir, 'a', FILES)).toContain('SKILL.md');
    expect(checkMove(`${dir}/a/r`, `${dir}/a/r/q`, 'folder', dir, 'a', FILES)).toContain('自分自身');
    expect(checkMove(`${dir}/a/r/x.md`, `${dir}/a/r/y.md`, 'file', dir, 'a', FILES)).toContain('既にあります');
    expect(checkMove(`${dir}/a/r/x.md`, `${dir}/a/${'x'.repeat(600)}`, 'file', dir, 'a', FILES)).toContain('長すぎます');
    expect(checkMove(`${dir}/a/r/x.md`, `${dir}/a/../q`, 'file', dir, 'a', FILES)).toContain('正しくありません');
  });
});
