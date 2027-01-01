import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '../shared/chat';

// The test environment is node (no DOM), so hooks are replaced with a tiny store, as in PracticeView.test.ts.
const store: unknown[] = [];
let hookIndex = 0;
const effects: (() => void)[] = [];
const fakeEl = { scrollIntoView: vi.fn() };

vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = hookIndex++;
    if (!(i in store)) store[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    return [store[i], (v: unknown) => { store[i] = typeof v === 'function' ? (v as (p: unknown) => unknown)(store[i]) : v; }];
  },
  useEffect: (f: () => void) => { effects.push(f); },
  useRef: () => ({ current: fakeEl }),
}));

import { ChatView, revealLatestQuestion } from './ChatView';

// Render once and run the messages effect, which is the last effect ChatView schedules.
function renderWith(messages: ChatMessage[]): void {
  store.length = 0;
  store[0] = messages;
  hookIndex = 0;
  effects.length = 0;
  ChatView();
  effects.at(-1)?.();
}

describe('ChatView scrolling', () => {
  beforeEach(() => {
    fakeEl.scrollIntoView.mockClear();
    (globalThis as { chrome?: unknown }).chrome = {
      storage: { session: { set: vi.fn(async () => {}) } },
    };
  });

  it('does not move the reader while a reply is still streaming', () => {
    renderWith([
      { role: 'user', content: 'How do I resolve a merge conflict?' },
      { role: 'assistant', content: 'First paragraph, still arriving…', sources: [], status: 'streaming' },
    ]);
    expect(fakeEl.scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not move the reader when a finished reply is saved', () => {
    renderWith([
      { role: 'user', content: 'How do I resolve a merge conflict?' },
      { role: 'assistant', content: 'Done.', sources: [], status: 'done' },
    ]);
    expect(fakeEl.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('revealLatestQuestion', () => {
  const older = { scrollIntoView: vi.fn() };
  const latest = { scrollIntoView: vi.fn() };
  const questionEls = [older, latest];

  beforeEach(() => {
    older.scrollIntoView.mockClear();
    latest.scrollIntoView.mockClear();
    // run the frame callback right away and expose only the question rows
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => cb());
    vi.stubGlobal('document', {
      querySelectorAll: (selector: string) => (selector === '.messages .msg.user' ? questionEls : []),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('brings the latest question to the top once, and nothing else', () => {
    revealLatestQuestion();
    expect(older.scrollIntoView).not.toHaveBeenCalled();
    expect(latest.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(latest.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
  });
});
