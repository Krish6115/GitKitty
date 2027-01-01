import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { postStream } from '../shared/api';
import { noteQuestion } from './LearningPath';
import { ChatView } from './ChatView';

// Like PracticeView.test.ts, inspect the actual view's event handlers in the node environment.
const store: unknown[] = [];
let hookIndex = 0;
vi.mock('preact/hooks', () => ({
  useState: (init: unknown) => {
    const i = hookIndex++;
    if (!(i in store)) store[i] = typeof init === 'function' ? (init as () => unknown)() : init;
    return [store[i], (v: unknown) => { store[i] = typeof v === 'function' ? (v as (p: unknown) => unknown)(store[i]) : v; }];
  },
  useRef: () => ({ current: null }),
  useEffect: () => {},
}));

vi.mock('./LearningPath', () => ({
  noteQuestion: vi.fn(),
  PathSummary: () => null,
}));
vi.mock('./chat-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./chat-helpers')>()),
  activePageContext: vi.fn().mockResolvedValue(null),
}));
vi.mock('../shared/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../shared/api')>()),
  postStream: vi.fn(async () => {}),
}));

interface ComposerProps {
  value: string;
  onInput: (event: { target: { value: string } }) => void;
  onKeyDown: (event: { key: string; shiftKey: boolean; isComposing: boolean; keyCode: number; preventDefault: () => void }) => void;
}

function findTextarea(node: unknown): ComposerProps | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findTextarea(child);
      if (found) return found;
    }
    return undefined;
  }
  if (!node || typeof node !== 'object') return undefined;
  const vnode = node as { type?: unknown; props?: { children?: unknown } };
  if (vnode.type === 'textarea') return vnode.props as ComposerProps;
  return findTextarea(vnode.props?.children);
}

function composer(): ComposerProps {
  hookIndex = 0;
  const field = findTextarea(ChatView());
  if (!field) throw new Error('chat composer not found');
  return field;
}

async function press(flags: Partial<{ key: string; shiftKey: boolean; isComposing: boolean; keyCode: number }> = {}) {
  const preventDefault = vi.fn();
  composer().onKeyDown({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13, ...flags, preventDefault });
  // Finish the async send path, if a regression accidentally starts it.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return preventDefault;
}

describe('ChatView IME keyboard input', () => {
  beforeEach(() => {
    store.length = 0;
    vi.clearAllMocks();
    vi.stubGlobal('chrome', {
      storage: { local: { get: vi.fn().mockResolvedValue({}) } },
    });
    composer().onInput({ target: { value: '日本語' } });
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { isComposing: true, keyCode: 13 },
    { isComposing: true, keyCode: 229 },
    { isComposing: false, keyCode: 229 },
  ])('does not submit or cancel a composition-confirming Enter (%j)', async (flags) => {
    const prevented = await press(flags);
    expect({
      prevented: prevented.mock.calls.length,
      questions: vi.mocked(noteQuestion).mock.calls.length,
      requests: vi.mocked(postStream).mock.calls.length,
      draft: composer().value,
    }).toEqual({ prevented: 0, questions: 0, requests: 0, draft: '日本語' });

    // After composition finishes, a separate Enter sends the completed text once.
    composer().onInput({ target: { value: '日本語の質問' } });
    expect(await press()).toHaveBeenCalledOnce();
    expect(noteQuestion).toHaveBeenCalledExactlyOnceWith('日本語の質問');
    expect(postStream).toHaveBeenCalledOnce();
    expect(postStream).toHaveBeenCalledWith('/tutor', expect.objectContaining({ question: '日本語の質問' }), expect.any(Function), expect.any(AbortSignal));
    expect(composer().value).toBe('');
  });

  it('keeps Shift+Enter and unrelated keys on their normal browser input paths', async () => {
    expect(await press({ shiftKey: true })).not.toHaveBeenCalled();
    expect(await press({ key: 'ArrowLeft', keyCode: 37 })).not.toHaveBeenCalled();
    expect(noteQuestion).not.toHaveBeenCalled();
    expect(postStream).not.toHaveBeenCalled();
    expect(composer().value).toBe('日本語');
  });
});
