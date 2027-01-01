import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourState } from '../shared/tour';
import * as tourNotes from '../shared/tour-notes';

const hookStore: unknown[] = [];
let hookIdx = 0;
let effects: Array<() => void | (() => void)> = [];
let cleanups: Array<() => void> = [];

vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = hookIdx++;
    if (!(i in hookStore)) hookStore[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    return [
      hookStore[i],
      (v: unknown) => {
        hookStore[i] = typeof v === 'function' ? (v as (p: unknown) => unknown)(hookStore[i]) : v;
      },
    ];
  },
  useRef: (init?: unknown) => {
    const i = hookIdx++;
    if (!(i in hookStore)) hookStore[i] = { current: init ?? null };
    return hookStore[i];
  },
  useEffect: (fn: () => void | (() => void)) => {
    effects.push(fn);
  },
}));

import { ContextPack, TourPanel } from './TourView';

function makeTourState(owner: string, repo: string, path = 'README.md'): TourState {
  const step = { path, title: 'Overview', what: 'Summary', why_it_matters: 'Start here' };
  return {
    owner,
    repo,
    sha: 'abcdef1234567',
    partial: false,
    currentIndex: 0,
    steps: [step],
    streaming: false,
    result: {
      meta: {
        owner,
        repo,
        sha: 'abcdef1234567',
        partial: false,
        cached: false,
        provider: 'test',
        repaired: false,
        droppedSteps: [],
        unreadableFiles: 0,
        defaultBranch: 'main',
      },
      tour: {
        summary: `${owner}/${repo} summary`,
        stack: ['TypeScript'],
        steps: [step],
        how_to_run: 'npm test',
        how_to_contribute: 'Open a PR',
        good_first_issue_tips: [],
      },
    },
  };
}

function findVNodes(
  node: unknown,
  pred: (n: { type?: unknown; props: Record<string, any> }) => boolean,
  out: Array<{ type?: unknown; props: Record<string, any> }> = [],
): Array<{ type?: unknown; props: Record<string, any> }> {
  if (Array.isArray(node)) {
    for (const c of node) findVNodes(c, pred, out);
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const v = node as { type?: unknown; props?: Record<string, any> };
  if (!v.props) return out;
  if (pred(v as { type?: unknown; props: Record<string, any> })) out.push(v as { type?: unknown; props: Record<string, any> });
  findVNodes(v.props.children, pred, out);
  return out;
}

function renderPanel(state: TourState) {
  hookIdx = 0;
  effects = [];
  const tree = TourPanel({ state, onAsk: vi.fn() });
  return tree;
}

function flushEffects() {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  for (const fn of effects) {
    const c = fn();
    if (typeof c === 'function') cleanups.push(c);
  }
  effects = [];
}

describe('TourPanel repo-scoped notes across delayed repo switches', () => {
  beforeEach(() => {
    hookStore.length = 0;
    cleanups = [];
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('clears prior repo notes, closes the editor, and blocks exports while the next repo loads', async () => {
    let resolveAlpha!: (v: Record<string, string>) => void;
    let resolveBeta!: (v: Record<string, string>) => void;
    const loadSpy = vi
      .spyOn(tourNotes, 'loadRepoNotes')
      .mockImplementationOnce(() => new Promise((r) => { resolveAlpha = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveBeta = r; }));

    const alpha = makeTourState('acme', 'alpha');
    const beta = makeTourState('acme', 'beta');

    // Mount repo alpha and load its private note on README.md
    renderPanel(alpha);
    flushEffects();
    resolveAlpha({ 'README.md': 'Alpha private secret note' });
    await Promise.resolve();

    let tree = renderPanel(alpha);
    expect(findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-text')).toHaveLength(1);
    const noteToggle = findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-toggle')[0]!;
    expect(noteToggle.props.disabled).toBe(false);
    noteToggle.props.onClick();

    tree = renderPanel(alpha);
    expect(findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-editor')).toHaveLength(1);

    // Switch to repo beta BEFORE beta's async load finishes: alpha note & editor must vanish immediately,
    // and export + note toggle must stay disabled while loading.
    tree = renderPanel(beta);
    expect(findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-text')).toHaveLength(0);
    expect(findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-editor')).toHaveLength(0);
    const betaToggle = findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-toggle')[0]!;
    expect(betaToggle.props.disabled).toBe(true);
    const betaPackVNode = findVNodes(tree, (n) => n.type === ContextPack)[0]!;
    expect(betaPackVNode.props.notesReady).toBe(false);
    expect(betaPackVNode.props.notes).toEqual({});
    const betaPackTree = ContextPack(betaPackVNode.props as Parameters<typeof ContextPack>[0]);
    expect(findVNodes(betaPackTree, (n) => n.props['data-kitty'] === 'context-copilot')[0]!.props.disabled).toBe(true);

    // Run effect to start beta load, then complete beta load with its own note
    flushEffects();
    expect(loadSpy).toHaveBeenCalledTimes(2);
    resolveBeta({ 'README.md': 'Beta note' });
    await Promise.resolve();

    tree = renderPanel(beta);
    const renderedNotes = findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-text');
    expect(renderedNotes).toHaveLength(1);
    expect(renderedNotes[0]!.props.children).toBe('Beta note');
    const loadedPackVNode = findVNodes(tree, (n) => n.type === ContextPack)[0]!;
    expect(loadedPackVNode.props.notesReady).toBe(true);
    const loadedPackTree = ContextPack(loadedPackVNode.props as Parameters<typeof ContextPack>[0]);
    expect(findVNodes(loadedPackTree, (n) => n.props['data-kitty'] === 'context-copilot')[0]!.props.disabled).toBe(false);
  });

  it('ignores a delayed load resolution from repo alpha after switching to repo beta', async () => {
    let resolveAlpha!: (v: Record<string, string>) => void;
    let resolveBeta!: (v: Record<string, string>) => void;
    vi.spyOn(tourNotes, 'loadRepoNotes')
      .mockImplementationOnce(() => new Promise((r) => { resolveAlpha = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveBeta = r; }));

    const alpha = makeTourState('acme', 'alpha');
    const beta = makeTourState('acme', 'beta');

    renderPanel(alpha);
    flushEffects();

    // Switch to beta before alpha resolves; alpha's cleanup must cancel its stale completion.
    renderPanel(beta);
    flushEffects();

    resolveAlpha({ 'README.md': 'Stale alpha leak' });
    await Promise.resolve();

    let tree = renderPanel(beta);
    expect(findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-text')).toHaveLength(0);

    resolveBeta({});
    await Promise.resolve();

    tree = renderPanel(beta);
    expect(findVNodes(tree, (n) => n.props['data-kitty'] === 'step-note-text')).toHaveLength(0);
    const loadedPackVNode = findVNodes(tree, (n) => n.type === ContextPack)[0]!;
    expect(loadedPackVNode.props.notesReady).toBe(true);
    const loadedPackTree = ContextPack(loadedPackVNode.props as Parameters<typeof ContextPack>[0]);
    expect(findVNodes(loadedPackTree, (n) => n.props['data-kitty'] === 'context-copilot')[0]!.props.disabled).toBe(false);
  });
});
