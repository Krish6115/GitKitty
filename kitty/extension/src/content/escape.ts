// Decide which open Kitty bubble Escape should close, and ignore Escape while typing in a GitHub text field.
import { isEditable } from './selection';

export type EscapeAction = 'guide' | 'panel' | 'error' | 'tour' | 'menu' | null;

export interface BubbleState {
  guide: boolean;
  panel: 'none' | 'issues' | 'preflight' | 'guides';
  hasRepo: boolean;
  phase: 'idle' | 'loading' | 'error';
  tourBubble: boolean;
  menuOpen: boolean;
}

/** Which open Kitty bubble Escape should close (mirrors KittyApp's render priority), or null when nothing is closable. */
export function escapeAction(s: BubbleState): EscapeAction {
  if (s.guide) return 'guide';
  if (s.panel === 'guides' && s.hasRepo) return 'panel';
  if (s.phase === 'loading') return null;
  if (s.phase === 'error') return 'error';
  if (s.tourBubble) return 'tour';
  if ((s.panel === 'issues' && s.hasRepo) || s.panel === 'preflight') return 'panel';
  if (s.menuOpen) return 'menu';
  return null;
}

/** True when a keydown event is an Escape press outside editable GitHub fields (input, textarea, contenteditable). */
export function shouldCloseOnEscape(e: Pick<KeyboardEvent, 'key' | 'target'> & { composedPath?: () => EventTarget[] }): boolean {
  if (e.key !== 'Escape') return false;
  const target = (e.composedPath?.()[0] ?? e.target) as Node | null;
  return !isEditable(target);
}
