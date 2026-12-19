import { afterEach, describe, expect, it, vi } from 'vitest';
import { escapeAction, shouldCloseOnEscape, type BubbleState } from './escape';

const base: BubbleState = {
  guide: false,
  panel: 'none',
  hasRepo: true,
  phase: 'idle',
  tourBubble: false,
  menuOpen: false,
};

describe('escapeAction', () => {
  it('returns null when nothing closable is open', () => {
    expect(escapeAction(base)).toBeNull();
    expect(escapeAction({ ...base, phase: 'loading', menuOpen: true })).toBeNull();
    expect(escapeAction({ ...base, panel: 'issues', hasRepo: false })).toBeNull();
    expect(escapeAction({ ...base, panel: 'guides', hasRepo: false })).toBeNull();
  });

  it('returns the action for each closable bubble', () => {
    expect(escapeAction({ ...base, menuOpen: true })).toBe('menu');
    expect(escapeAction({ ...base, panel: 'issues' })).toBe('panel');
    expect(escapeAction({ ...base, panel: 'guides' })).toBe('panel');
    expect(escapeAction({ ...base, panel: 'preflight', hasRepo: false })).toBe('panel');
    expect(escapeAction({ ...base, phase: 'error' })).toBe('error');
    expect(escapeAction({ ...base, tourBubble: true })).toBe('tour');
    expect(escapeAction({ ...base, guide: true })).toBe('guide');
  });

  it('follows KittyApp render priority when multiple flags are set', () => {
    expect(escapeAction({ ...base, guide: true, tourBubble: true, menuOpen: true })).toBe('guide');
    expect(escapeAction({ ...base, panel: 'guides', tourBubble: true })).toBe('panel');
    expect(escapeAction({ ...base, tourBubble: true, panel: 'issues', menuOpen: true })).toBe('tour');
    expect(escapeAction({ ...base, panel: 'issues', menuOpen: true })).toBe('panel');
  });
});

describe('shouldCloseOnEscape', () => {
  afterEach(() => vi.unstubAllGlobals());

  class FakeElement {
    parentElement: FakeElement | null = null;
    isContentEditable = false;
  }
  class FakeInput extends FakeElement {}
  class FakeTextarea extends FakeElement {}

  const stubDom = (): void => {
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('HTMLInputElement', FakeInput);
    vi.stubGlobal('HTMLTextAreaElement', FakeTextarea);
  };

  it('ignores non-Escape keys', () => {
    stubDom();
    expect(shouldCloseOnEscape({ key: 'Enter', target: new FakeElement() as unknown as EventTarget })).toBe(false);
  });

  it('allows Escape on non-editable elements', () => {
    stubDom();
    expect(shouldCloseOnEscape({ key: 'Escape', target: new FakeElement() as unknown as EventTarget })).toBe(true);
    expect(shouldCloseOnEscape({ key: 'Escape', target: null })).toBe(true);
  });

  it('ignores Escape inside input, textarea, contenteditable, and shadow DOM inputs', () => {
    stubDom();
    expect(shouldCloseOnEscape({ key: 'Escape', target: new FakeInput() as unknown as EventTarget })).toBe(false);
    expect(shouldCloseOnEscape({ key: 'Escape', target: new FakeTextarea() as unknown as EventTarget })).toBe(false);

    const editable = new FakeElement();
    editable.isContentEditable = true;
    const child = new FakeElement();
    child.parentElement = editable;
    expect(shouldCloseOnEscape({ key: 'Escape', target: child as unknown as EventTarget })).toBe(false);

    const host = new FakeElement();
    const innerInput = new FakeInput();
    expect(
      shouldCloseOnEscape({
        key: 'Escape',
        target: host as unknown as EventTarget,
        composedPath: () => [innerInput as unknown as EventTarget, host as unknown as EventTarget],
      }),
    ).toBe(false);
  });
});
