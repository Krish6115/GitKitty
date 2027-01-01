import { beforeEach, describe, expect, it, vi } from 'vitest';

// The test environment is node (no DOM), so hooks run on a small store: a state change renders again, and an
// effect runs when its dependencies change, after the cleanup of its last run.
const hooks: any[] = [];
let index = 0;
let dirty = false;
let queue: Array<() => void> = [];
const same = (a?: unknown[], b?: unknown[]): boolean => Boolean(a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i])));
vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = index++;
    hooks[i] ??= { value: init };
    return [hooks[i].value, (v: unknown) => {
      const next = typeof v === 'function' ? (v as (p: unknown) => unknown)(hooks[i].value) : v;
      if (!Object.is(next, hooks[i].value)) { hooks[i].value = next; dirty = true; }
    }];
  },
  useRef: (init: unknown) => (hooks[index] ??= { current: init }, hooks[index++]),
  useEffect: (fn: () => unknown, deps?: unknown[]) => {
    const i = index++;
    const last = hooks[i];
    if (last && same(last.deps, deps)) return;
    hooks[i] = { deps };
    queue.push(() => { last?.cleanup?.(); hooks[i].cleanup = fn(); });
  },
}));

import { FIRST_PR_KEY, FirstPrView } from './FirstPrView';

const local: Record<string, unknown> = {};
const session: Record<string, unknown> = {};
let pageUrl = '';
let writes = 0;
/** Answers that are held back until the test lets them go. */
let slow: { local?: Promise<void>; tabs?: Promise<void> } = {};
const event = { addListener: () => {}, removeListener: () => {} };
const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);

let tree: unknown;
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
    if (!dirty && !queue.length) continue;
    dirty = false;
    index = 0;
    tree = FirstPrView();
    for (const run of queue.splice(0)) run();
  }
}
/** Opens the checklist as the side panel does: a new component that reads what is stored. */
async function open(): Promise<void> {
  for (const h of hooks) h?.cleanup?.();
  hooks.length = 0;
  queue = [];
  dirty = true;
  await settle();
}
function find(node: unknown, pred: (n: { type?: unknown; props: Record<string, any> }) => boolean): Array<Record<string, any>> {
  if (Array.isArray(node)) return node.flatMap((n) => find(n, pred));
  const v = node as { type?: unknown; props?: Record<string, any> } | null;
  if (!v || typeof v !== 'object' || !v.props) return [];
  return [...(pred(v as { props: Record<string, any> }) ? [v.props] : []), ...find(v.props.children, pred)];
}
const ticked = (): string[] => find(tree, (n) => n.type === 'li' && find(n.props.children, (c) => c.type === 'input')[0]?.checked).map((p) => p['data-step']);
const issueUrl = (): string | undefined => find(tree, (n) => n.type === 'a' && /\/issues\//.test(n.props.href))[0]?.href;
async function tick(id: string): Promise<void> {
  const step = find(tree, (n) => n.type === 'li' && n.props['data-step'] === id)[0];
  find(step?.children, (n) => n.type === 'input')[0]?.onChange();
  await settle();
}
async function startOver(): Promise<void> {
  find(tree, (n) => n.type === 'button' && n.props.children === 'Start over')[0]?.onClick();
  await settle();
}
/** "Help me fix this" on an issue, then the checklist. */
async function helpMeFix(repo: string, number: number, login?: string): Promise<void> {
  const [owner, name] = repo.split('/');
  session['kitty:tour'] = { owner, repo: name, login, result: { meta: { defaultBranch: 'main', issue: { number, title: `Issue ${number}`, url: `https://github.com/${repo}/issues/${number}`, labels: [] } } } };
  await open();
}

beforeEach(async () => {
  for (const store of [local, session]) for (const key of Object.keys(store)) delete store[key];
  pageUrl = '';
  slow = {};
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: async (key: string) => { const value = copy(local[key]); await slow.local; return value === undefined ? {} : { [key]: value }; },
        set: async (values: Record<string, unknown>) => { writes++; Object.assign(local, copy(values)); },
      },
      session: { get: async (key: string) => ({ [key]: copy(session[key]) }) },
      onChanged: event,
    },
    tabs: { query: async () => { const url = pageUrl; await slow.tabs; return [{ url }]; }, onActivated: event, onUpdated: event },
  };
});

describe('first pull request checklist', () => {
  it('starts another issue with its own ticks and gives the first ones back', async () => {
    await helpMeFix('kitty/a', 1);
    await tick('commit');
    await tick('merged');
    expect(ticked()).toEqual(['pick', 'commit', 'merged']);

    await helpMeFix('kitty/a', 2);
    expect(issueUrl()).toBe('https://github.com/kitty/a/issues/2');
    expect(ticked()).toEqual(['pick']);
    await tick('claim');

    await helpMeFix('kitty/a', 1);
    expect(ticked()).toEqual(['pick', 'commit', 'merged']);
    await helpMeFix('kitty/a', 2);
    expect(ticked()).toEqual(['pick', 'claim']);
  });

  it('keeps issue #1 of two repositories apart, whatever the case of their names', async () => {
    await helpMeFix('kitty/a', 1);
    await tick('fork');
    await helpMeFix('kitty/b', 1);
    expect(ticked()).toEqual(['pick']);
    await helpMeFix('Kitty/A', 1);
    expect(ticked()).toEqual(['pick', 'fork']);
  });

  it('clears only the issue on screen with Start over', async () => {
    await helpMeFix('kitty/a', 1);
    await tick('fork');
    await helpMeFix('kitty/b', 1);
    await tick('claim');
    await startOver();
    expect(ticked()).toEqual([]);

    await open();
    expect(ticked()).toEqual(['pick']);
    await helpMeFix('kitty/a', 1);
    expect(ticked()).toEqual(['pick', 'fork']);
    await helpMeFix('kitty/b', 1);
    expect(ticked()).toEqual(['pick']);
  });

  it('leaves progress saved before this change with the issue it was for', async () => {
    const issue = { repo: 'kitty/a', number: 1, title: 'Issue 1', url: 'https://github.com/kitty/a/issues/1', defaultBranch: 'main' };
    local[FIRST_PR_KEY] = { done: { pick: true, fork: true }, issue, login: 'me' };
    await open();
    expect(ticked()).toEqual(['pick', 'fork']);
    await helpMeFix('kitty/b', 1);
    expect(ticked()).toEqual(['pick']);
    await helpMeFix('kitty/a', 1);
    expect(ticked()).toEqual(['pick', 'fork']);
    expect(local[FIRST_PR_KEY]).toMatchObject({ login: 'me' });
  });

  it('gives steps ticked before an issue was picked to the first issue', async () => {
    await open();
    await tick('claim');
    await helpMeFix('kitty/a', 1);
    expect(ticked()).toEqual(['pick', 'claim']);
    await helpMeFix('kitty/b', 1);
    expect(ticked()).toEqual(['pick']);
  });

  it('does not write over the saved checklists while they are being read', async () => {
    await helpMeFix('kitty/a', 1);
    await tick('fork');
    let answer = (): void => {};
    slow.local = new Promise((resolve) => { answer = resolve; });
    writes = 0;
    await helpMeFix('kitty/b', 1);
    expect(writes).toBe(0);
    answer();
    await settle();
    expect(issueUrl()).toBe('https://github.com/kitty/b/issues/1');
    slow = {};
    await helpMeFix('kitty/a', 1);
    expect(ticked()).toEqual(['pick', 'fork']);
  });

  it('keeps the ticks, and saves nothing, when the same issue is opened again', async () => {
    pageUrl = 'https://github.com/kitty/a/issues/1';
    await helpMeFix('kitty/a', 1);
    await tick('fork');
    writes = 0;
    await open();
    expect(ticked()).toEqual(['pick', 'fork']);
    expect(writes).toBe(0);
  });

  it('ticks the steps that the page you are on proves', async () => {
    pageUrl = 'https://github.com/kitty/a/pull/9';
    await helpMeFix('kitty/a', 1);
    expect(ticked()).toEqual(['pick', 'fork', 'branch', 'change', 'commit', 'push']);
  });

  it('does not bring the last issue back when its page is looked up late', async () => {
    await helpMeFix('kitty/a', 1);
    pageUrl = 'https://github.com/kitty/a/pull/9';
    let answer = (): void => {};
    slow.tabs = new Promise((resolve) => { answer = resolve; });
    await helpMeFix('kitty/b', 1);
    answer();
    await settle();
    expect(issueUrl()).toBe('https://github.com/kitty/b/issues/1');
    expect(ticked()).toEqual(['pick']);
  });
});
