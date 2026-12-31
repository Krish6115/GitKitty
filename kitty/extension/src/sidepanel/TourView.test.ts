import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourState } from '../shared/tour';

const store: unknown[] = [];
let hookIndex = 0;

vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = hookIndex++;
    if (!(i in store)) store[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    return [store[i], (v: unknown) => { store[i] = typeof v === 'function' ? (v as (p: unknown) => unknown)(store[i]) : v; }];
  },
  useEffect: () => {},
  useRef: () => ({ current: null }),
}));

vi.mock('./chat-helpers', () => ({
  openCopilot: vi.fn(),
}));

const openStepSpy = vi.fn();
vi.mock('../shared/tour', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/tour')>();
  return actual;
});

import { TourPanel } from './TourView';

function findAll(
  node: unknown,
  pred: (n: { type?: unknown; props: Record<string, unknown> }) => boolean,
  acc: Array<{ type?: unknown; props: Record<string, any> }> = [],
): Array<{ type?: unknown; props: Record<string, any> }> {
  if (Array.isArray(node)) {
    for (const c of node) findAll(c, pred, acc);
    return acc;
  }
  if (!node || typeof node !== 'object') return acc;
  const v = node as { type?: unknown; props?: Record<string, unknown> };
  if (!v.props) return acc;
  if (pred(v as { type?: unknown; props: Record<string, unknown> })) {
    acc.push(v as { type?: unknown; props: Record<string, any> });
  }
  findAll(v.props.children, pred, acc);
  return acc;
}

function makeState(): TourState {
  return {
    tabId: 1,
    owner: 'o',
    repo: 'r',
    sha: 'abc123',
    currentIndex: 0,
    streaming: false,
    steps: Array.from({ length: 5 }, (_, idx) => ({
      title: `Step ${idx + 1}`,
      path: idx === 4 ? 'src/target-five.ts' : `src/file-${idx + 1}.ts`,
      line: 1,
      body: 'body',
    })),
    result: {
      meta: { owner: 'o', repo: 'r', sha: 'abc123', provider: 'mock', partial: false },
      tour: {
        summary: 'summary',
        stack: ['TypeScript'],
        how_to_run: 'npm test',
        how_to_contribute: 'open a PR',
        good_first_issue_tips: [],
        steps: Array.from({ length: 5 }, (_, idx) => ({
          title: `Step ${idx + 1}`,
          path: idx === 4 ? 'src/target-five.ts' : `src/file-${idx + 1}.ts`,
          line: 1,
          body: 'body',
        })),
      },
    },
  } as unknown as TourState;
}

describe('TourPanel step filter', () => {
  beforeEach(() => {
    store.length = 0;
    openStepSpy.mockReset();
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: { session: { set: vi.fn().mockResolvedValue(undefined) } },
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 7 }]),
        update: vi.fn().mockResolvedValue(undefined),
      },
    };
  });

  it('shows original step number 5 and targets index 4 when filtering to step 5', async () => {
    const onAsk = vi.fn();
    const state = makeState();

    hookIndex = 0;
    const initialTree = TourPanel({ state, onAsk });
    const input = findAll(initialTree, (n) => n.type === 'input' && n.props['aria-label'] === 'Filter tour steps')[0]!;
    input.props.onInput({ currentTarget: { value: 'target-five' } });

    hookIndex = 0;
    const filteredTree = TourPanel({ state, onAsk });
    const items = findAll(filteredTree, (n) => n.type === 'li');
    expect(items).toHaveLength(1);
    expect(items[0]!.props.value).toBe(5);

    const numSpan = findAll(items[0], (n) => n.type === 'span' && n.props['data-kitty'] === 'step-num')[0]!;
    expect(numSpan.props.children).toEqual([5, '.']);

    const openBtn = findAll(items[0], (n) => n.type === 'button' && n.props.class === 'step')[0]!;
    openBtn.props.onClick();
    await vi.waitFor(() => {
      expect((globalThis as any).chrome.tabs.update).toHaveBeenCalledWith(
        7,
        { url: expect.stringContaining('src/target-five.ts') },
      );
    });

    const askBtn = findAll(items[0], (n) => n.type === 'button' && n.props.title === 'Ask about this step')[0]!;
    askBtn.props.onClick();
    expect(onAsk).toHaveBeenCalledWith(4);
  });
});
