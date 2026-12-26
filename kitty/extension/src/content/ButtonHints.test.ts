import { describe, expect, it } from 'vitest';
import { hintBounds } from './ButtonHints';
import { bubblePosition } from './selection';

describe('button hint placement', () => {
  const row = { left: 24, right: 364, top: 265, bottom: 297 };

  it('uses the button itself outside a menu', () => {
    const button = { closest: () => null, getBoundingClientRect: () => row } as unknown as Element;
    expect(hintBounds(button)).toEqual(row);
  });

  it('leaves the next menu item and the dropdown trigger visible', () => {
    const trigger = { getBoundingClientRect: () => ({ top: 224, bottom: 256 }) };
    const menu = {
      getBoundingClientRect: () => ({ left: 20, right: 368, top: 261, bottom: 335 }),
      closest: () => ({ querySelector: () => trigger }),
    };
    const item = {
      closest: (selector: string) => selector === '[role="menu"]' ? menu : null,
      getBoundingClientRect: () => row,
    } as unknown as Element;
    const bounds = hintBounds(item);
    const size = { w: 340, h: 118 };
    expect(bubblePosition(bounds, { width: 800, height: 600 }, size).top).toBe(335 + 8);
    expect(bubblePosition(bounds, { width: 800, height: 360 }, size).top).toBe(224 - 8 - size.h);
  });
});
