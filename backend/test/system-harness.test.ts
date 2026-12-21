import { skillsForSystem, systemsForSkill } from '../src/services/system-harness';
import { defaultSettings } from '../src/services/settings.service';

const app = {
  systems: ['system1', 'system2', 'system3'],
  systemHarness: {
    system1: { skills: ['common', 'a', 'gone'] },
    system2: { skills: ['common'] },
    system3: { skills: ['gone'] },
    removed: { skills: ['a'] },
  },
};
const skills = ['a', 'b', 'common', 'orphan'];

describe('システムごとのスキル(system-harness)', () => {
  it('対象システムにチェックのあるスキルを、AI に渡すスキルの順で返す。存在しないスキルは除く', () => {
    expect(skillsForSystem(app, 'system1', skills)).toEqual(['a', 'common']);
    expect(skillsForSystem(app, 'system2', skills)).toEqual(['common']);
  });

  it('対象システムなし・案内できるシステムにない・チェックのあるスキルが 1 つもない(存在しないスキルだけ・対応づけなし)ときは、すべてのスキルから選べる(null)', () => {
    expect(skillsForSystem(app, null, skills)).toBeNull();
    expect(skillsForSystem(app, 'removed', skills)).toBeNull();
    expect(skillsForSystem(app, 'system3', skills)).toBeNull();
    expect(skillsForSystem({ ...app, systemHarness: {} }, 'system1', skills)).toBeNull();
  });

  it('スキルを使うシステムを、案内できるシステムの順で返す。どのシステムにもなければ空', () => {
    expect(systemsForSkill(app, 'common')).toEqual(['system1', 'system2']);
    expect(systemsForSkill(app, 'a')).toEqual(['system1']);
    expect(systemsForSkill(app, 'orphan')).toEqual([]);
  });

  it('設定の既定は、対応づけなし', () => {
    expect(defaultSettings().app.systemHarness).toEqual({});
  });
});

describe('システム名が Object のプロパティ名と同じとき', () => {
  it('継承したプロパティを紐付けとして読まない', () => {
    const app = { systems: ['constructor', 'toString'], systemHarness: {} };
    expect(skillsForSystem(app, 'constructor', ['a'])).toBeNull();
    expect(systemsForSkill(app, 'a')).toEqual([]);
  });
});
