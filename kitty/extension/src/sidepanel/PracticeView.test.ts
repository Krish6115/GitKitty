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

// useState order in PracticeView: sc, state, lines, input, solved, showHint, past, commands, offset
const IDX = { sc: 0, lines: 2, input: 3, solved: 4 } as const;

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

describe('practice command recall', () => {
  beforeEach(() => { store.length = 0; });

  const field = () => findVNode(render(), (n) => n.type === 'input')!.props;
  const type = (value: string) => field().onInput({ currentTarget: { value } });
  const press = (key: string, flags = {}) => {
    field().onKeyDown({ key, preventDefault: vi.fn(), ...flags });
    return field().value;
  };
  const submit = (value?: string) => {
    if (value !== undefined) type(value);
    findVNode(render(), (n) => n.type === 'form')!.props.onSubmit({ preventDefault: vi.fn() });
  };

  it('walks submitted commands without running them and restores the exact draft', () => {
    submit('git status');
    submit('git log');
    submit('  ');
    submit(' git log ');
    type('git rebase ');
    const before = store[IDX.lines];
    expect(press('ArrowUp')).toBe('git log');
    expect(press('ArrowUp')).toBe('git status');
    expect(press('ArrowUp')).toBe('git status');
    expect(press('ArrowDown')).toBe('git log');
    expect(press('ArrowDown')).toBe('git rebase ');
    expect(store[IDX.lines]).toBe(before);
  });

  it('keeps edits to a recalled command as a new draft without overwriting history', () => {
    submit('git log');
    press('ArrowUp');
    type('git log --oneline');
    expect(press('ArrowDown')).toBe('git log --oneline');
    expect(press('ArrowUp')).toBe('git log');
    expect(press('ArrowDown')).toBe('git log --oneline');
  });

  it('submits the displayed command instead of the saved draft on Enter', () => {
    submit('git status');
    type('clear');
    expect(press('ArrowUp')).toBe('git status');
    submit();
    expect(store[IDX.lines]).toEqual([
      expect.objectContaining({ cmd: 'git status' }),
      expect.objectContaining({ cmd: 'git status' }),
    ]);
    expect(field().value).toBe('');
  });

  it('leaves an empty history, modified keys and IME input alone', () => {
    type('draft');
    expect(press('ArrowUp')).toBe('draft');
    submit('help');
    type('other');
    expect(press('ArrowUp', { shiftKey: true })).toBe('other');
    expect(press('ArrowUp', { isComposing: true })).toBe('other');
  });

  it('resets recall on restart and scenario changes, independently of the visible log', () => {
    submit('help');
    submit('clear');
    expect(press('ArrowUp')).toBe('clear');
    expect(press('ArrowUp')).toBe('help');
    buttonByText(render(), 'Start over')!.props.onClick();
    expect(press('ArrowUp')).toBe('');
    submit('git status');
    findVNode(render(), (n) => n.type === 'select')!.props.onChange({ target: { value: SCENARIOS[1]!.id } });
    expect(press('ArrowUp')).toBe('');
  });
});

describe('practice undo', () => {
  beforeEach(() => { store.length = 0; });

  // useState order in PracticeView: sc, state, lines, input, solved, showHint, past, commands, offset
  const STATE = 1;
  const PAST = 6;
  const undoButton = () => findVNode(render(), (n) => n.type === 'button' && n.props['data-kitty'] === 'practice-undo')!;
  const submit = (value: string) => {
    store[IDX.input] = value;
    findVNode(render(), (n) => n.type === 'form')!.props.onSubmit({ preventDefault: vi.fn() });
  };

  it('leaves Undo disabled after inspections on a fresh exercise', () => {
    render();
    expect(undoButton().props.disabled).toBe(true);
    for (const cmd of ['git status', 'git log', 'git reflog', 'git branch']) {
      submit(cmd);
      expect(undoButton().props.disabled).toBe(true);
    }
    expect((store[PAST] as unknown[])).toHaveLength(0);
  });

  it('records undo only for commands that change the repository', () => {
    render();
    submit('edit');
    expect(undoButton().props.disabled).toBe(false);
    expect((store[PAST] as unknown[])).toHaveLength(1);
    submit('git add .');
    expect((store[PAST] as unknown[])).toHaveLength(2);
    submit('git status');
    submit('git log');
    expect((store[PAST] as unknown[])).toHaveLength(2);
    // Every command still prints in the terminal, inspections included.
    expect((store[IDX.lines] as { cmd: string }[]).map((l) => l.cmd)).toEqual([
      'edit', 'git add .', 'git status', 'git log',
    ]);
    // One undo goes back to the edit, in the working tree rather than staged.
    undoButton().props.onClick();
    expect(store[STATE]).toMatchObject({ working: 1, staged: 0 });
  });
});
