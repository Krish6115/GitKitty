// Hover a GitHub button to see what it does, its risk and any equivalent Git commands.
// Can be turned off in Settings.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { hintFor, type ButtonHint } from '../shared/github-buttons';
import { getSettings } from '../shared/settings';
import { Icon } from '../shared/Icon';
import { bubblePosition, type Rect } from './selection';

const RISK: Record<ButtonHint['risk'], { label: string; cls: string }> = {
  safe: { label: 'Safe', cls: 'risk-safe' },
  rewrites_history: { label: 'Rewrites history', cls: 'risk-rewrite' },
  can_lose_work: { label: 'Can lose work', cls: 'risk-danger' },
};
const DELAY_MS = 600;

/** The button-like element under the pointer and its visible text. */
function buttonAt(target: EventTarget | null): { el: Element; text: string } | null {
  const el = target instanceof Element ? target.closest('button, summary, a[role="button"], a[class*="btn"], a[class*="Button"], input[type="submit"], [role="menuitem"], [role="option"]') : null;
  if (!el || el.closest('#kitty-root')) return null;
  const text = el instanceof HTMLInputElement ? el.value : (el.textContent ?? '');
  return { el, text };
}

/** Keep the entire dropdown clear, including its trigger when the hint flips above it. */
export function hintBounds(button: Element): Rect {
  const menu = button.closest('[role="menu"]');
  const rect = (menu ?? button).getBoundingClientRect();
  const trigger = menu?.closest('details[open]')?.querySelector(':scope > summary')?.getBoundingClientRect();
  if (!trigger) return rect;
  return {
    left: rect.left, right: rect.right,
    top: Math.min(rect.top, trigger.top), bottom: Math.max(rect.bottom, trigger.bottom),
  };
}

export function ButtonHints() {
  const [enabled, setEnabled] = useState(true);
  const [shown, setShown] = useState<{ hint: ButtonHint; rect: Rect } | null>(null);
  const tooltip = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = tooltip.current;
    if (!shown || !el) return;
    const { width, height } = el.getBoundingClientRect();
    const vp = { width: window.innerWidth, height: window.innerHeight };
    const { top, left } = bubblePosition(shown.rect, vp, { w: width, h: height });
    el.style.top = `${Math.round(top)}px`;
    el.style.left = `${Math.round(left)}px`;
  }, [shown]);

  useEffect(() => {
    void getSettings().then((s) => setEnabled(s.explainButtons !== false));
    const onStorage = (c: Record<string, chrome.storage.StorageChange>, area: string): void => {
      if (area === 'local' && c['kitty:settings']) void getSettings().then((s) => setEnabled(s.explainButtons !== false));
    };
    chrome.storage.onChanged.addListener(onStorage);
    return () => chrome.storage.onChanged.removeListener(onStorage);
  }, []);

  useEffect(() => {
    if (!enabled) return setShown(null);
    let timer = 0;
    let current: Element | null = null;
    const onOver = (e: MouseEvent): void => {
      const b = buttonAt(e.target);
      if (b?.el === current) return;
      current = b?.el ?? null;
      clearTimeout(timer);
      if (!b) return;
      const hint = hintFor(b.text, location.href);
      // Other picker options can be branch names such as "fork" or "revert".
      if (!hint || (b.el.getAttribute('role') === 'option' && hint.id !== 'create-branch')) return setShown(null);
      timer = window.setTimeout(() => {
        setShown({ hint, rect: hintBounds(b.el) });
      }, DELAY_MS);
    };
    const hide = (): void => {
      clearTimeout(timer);
      current = null;
      setShown(null);
    };
    const onOut = (e: MouseEvent): void => {
      if (!buttonAt(e.relatedTarget) || buttonAt(e.relatedTarget)?.el !== current) hide();
    };
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('mouseout', onOut, true);
    window.addEventListener('scroll', hide, { passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mouseover', onOver, true);
      document.removeEventListener('mouseout', onOut, true);
      window.removeEventListener('scroll', hide);
    };
  }, [enabled]);

  if (!shown) return null;
  const { hint } = shown;
  return (
    <div ref={tooltip} class="bubble button-hint" data-kitty="button-hint" role="tooltip">
      <div class="meta">
        <span class="hint-title">
          <Icon name="info" />
          <span>What “{hint.title}” does</span>
        </span>
        <span class={`risk ${RISK[hint.risk].cls}`}>{RISK[hint.risk].label}</span>
      </div>
      <p>{hint.what}</p>
      {hint.git.length > 0 ? (
        <>
          <p class="small"><strong>In Git terms:</strong></p>
          <pre><code>{hint.git.join('\n')}</code></pre>
        </>
      ) : (
        <span class="github-only">
          <Icon name="mark-github" size={14} />
          <span>No Git command for this action</span>
        </span>
      )}
      {hint.note && <p class="hint">{hint.note}</p>}
    </div>
  );
}
