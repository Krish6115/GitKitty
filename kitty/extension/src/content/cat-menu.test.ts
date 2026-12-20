import { describe, expect, it, vi } from 'vitest';
import { menuItems, type MenuActions, type MenuContext } from './CatMenu';

const makeActions = (): MenuActions => ({
  onCi: vi.fn(),
  onFixIssue: vi.fn(),
  onPreflight: vi.fn(),
  onPrTour: vi.fn(),
  onTour: vi.fn(),
  onResume: vi.fn(),
  onFindIssues: vi.fn(),
  onGuides: vi.fn(),
  onAsk: vi.fn(),
});

const repo = { owner: 'Krish6115', repo: 'GitKitty' };
const resume = { step: 2, total: 5 };

const base = (act: MenuActions): MenuContext => ({
  repo,
  issueNo: null,
  prNo: null,
  ciRun: false,
  resume: null,
  act,
});

describe('menuItems', () => {
  it('returns existing actions for each page without a hidden or saved tour', () => {
    const act = makeActions();
    expect(menuItems(base(act)).map((i) => i.id)).toEqual(['start-tour', 'find-issues', 'show-me-how']);
    expect(menuItems({ ...base(act), issueNo: 43 }).map((i) => i.id)).toEqual(['fix-this-issue', 'start-tour']);
    expect(menuItems({ ...base(act), prNo: 42 }).map((i) => i.id)).toEqual(['preflight', 'pr-tour', 'show-me-how']);
    expect(menuItems({ ...base(act), ciRun: true }).map((i) => i.id)).toEqual(['ci-explain', 'show-me-how']);
    expect(menuItems({ ...base(act), repo: null })).toEqual([]);
  });

  it('shows Resume tour on repo, issue, PR and CI pages within the 4-action limit', () => {
    const act = makeActions();
    const cases: [string, Partial<MenuContext>, string[]][] = [
      ['repo', {}, ['resume-tour', 'start-tour', 'find-issues']],
      ['issue', { issueNo: 43 }, ['resume-tour', 'fix-this-issue', 'start-tour']],
      ['pr', { prNo: 42 }, ['resume-tour', 'preflight', 'pr-tour']],
      ['ci', { ciRun: true }, ['resume-tour', 'ci-explain', 'show-me-how']],
    ];
    for (const [, overrides, expectedIds] of cases) {
      const items = menuItems({ ...base(act), ...overrides, resume });
      expect(items.map((i) => i.id)).toEqual(expectedIds);
      expect(items.length).toBeLessThanOrEqual(3); // + fixed "Ask Kitty" button = at most 4 actions
      expect(items[0]?.label).toBe('Resume tour (step 2 of 5)');
    }
    expect(menuItems({ ...base(act), repo: null, resume })).toEqual([]);
  });

  it('wires Resume tour to act.onResume', () => {
    const act = makeActions();
    const items = menuItems({ ...base(act), prNo: 42, resume });
    items[0]?.run();
    expect(act.onResume).toHaveBeenCalledTimes(1);
  });
});
