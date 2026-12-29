import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENARIOS } from '../shared/practice-scenarios';
import { freshPracticeState, PracticeView } from './PracticeView';

// The test environment is node (no DOM), so hooks are replaced with a tiny store. PracticeView is a plain
// function: calling it returns the vnode tree, and the handlers in that tree are invoked directly.
const store: unknown[] = [];
let hookIndex = 0;
let effects: Array<() => void> = [];
vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = hookIndex++;
    if (!(i in store)) store[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    return [store[i], (v: unknown) => { store[i] = typeof v === 'function' ? (v as (p: unknown) => unknown)(store[i]) : v; }];
  },
  useRef: () => ({ current: null }),
  useEffect: (fn: () => void) => { effects.push(fn); },
}));

// useState order in PracticeView: sc, state, lines, input, solved, showHint, past
const IDX = { sc: 0, input: 3, solved: 4 } as const;

function render(scenarioId?: string) {
  hookIndex = 0;
  effects = [];
  return PracticeView({ scenarioId });
}
function findVNode(node: unknown, pred: (n: { type?: unknown; props: Record<string, unknown> }) => boolean): { props: Record<string, any> } | undefined {
  if (Array.isArray(node)) {
    for (const c of node) { const f = findVNode(c, pred); if (f) return f; }
    return undefined;
  }
  if (!node || typeof node !== 'object') return undefined;
  const v = node as { type?: unknown; props?: Record<string, unknown> };
  if (!v.props) return undefined;
  if (pred(v as { type?: unknown; props: Record<string, unknown> })) return v as { props: Record<string, any> };
  return findVNode(v.props.children, pred);
}
function buttonByText(tree: unknown, text: string) {
  return findVNode(tree, (n) => n.type === 'button' && n.props.children === text);
}

describe('practice view reset', () => {
  beforeEach(() => { store.length = 0; });

  it('clears a leftover command draft when a scenario starts', () => {
    const next = SCENARIOS[0]!;
    expect(freshPracticeState(next).input).toBe('');
    expect(freshPracticeState(next).solved).toBe(false);
  });

  it('clears the input and solved state when the scenario dropdown changes', () => {
    const tree = render();
    store[IDX.input] = 'git reset --hard HEAD~1';
    store[IDX.solved] = true;
    const select = findVNode(tree, (n) => n.type === 'select');
    expect(select).toBeDefined();
    select!.props.onChange({ target: { value: SCENARIOS[1]!.id } });
    expect(store[IDX.sc]).toBe(SCENARIOS[1]);
    expect(store[IDX.input]).toBe('');
    expect(store[IDX.solved]).toBe(false);
  });

  it('clears the input when Start over is pressed', () => {
    const tree = render();
    store[IDX.input] = 'git reset --hard HEAD~1';
    const btn = buttonByText(tree, 'Start over');
    expect(btn).toBeDefined();
    btn!.props.onClick();
    expect(store[IDX.input]).toBe('');
  });

  it('clears the input when the scenarioId prop changes', () => {
    render(SCENARIOS[0]!.id);
    store[IDX.input] = 'git reset --hard HEAD~1';
    render(SCENARIOS[1]!.id);
    // Run the effects the render registered, as Preact would after mount.
    for (const fn of effects) fn();
    expect(store[IDX.sc]).toBe(SCENARIOS[1]);
    expect(store[IDX.input]).toBe('');
  });
});
