// "Check what you learned": a short quiz built from a finished tour, with no model call. Each question describes one
// step's file and asks which file it was; the other choices are files from the same tour.
import type { TourState } from './tour';

export interface TourQuestion {
  /** Index of the step this question is about (also the right answer). */
  step: number;
  clue: string;
  /** Step indexes, in the order shown. */
  choices: number[];
}

export const QUIZ_LENGTH = 3;
const CHOICES = 4;

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The first sentence of a note, without Markdown. */
export const firstSentence = (md: string): string =>
  (md.replace(/[`*]|\[|\]\([^)]*\)/g, '').trim().split(/(?<=[.!?])\s+(?=[A-Z])/)[0] ?? '').trim();

/** The file's own name in its description would give the answer away. */
export function hideName(text: string, path: string): string {
  const base = path.split('/').pop() ?? path;
  const stem = base.replace(/\.[^.]+$/, '');
  const hide = (t: string, name: string, flags: string): string => t.replace(new RegExp(`(?<![\\w/.-])${escape(name)}(?![\\w/-])`, flags), '___');
  const named = [path, base].sort((a, b) => b.length - a.length).reduce((t, n) => hide(t, n, 'gi'), text);
  // a stem like README or docker-compose names the file; one like "server" is an ordinary word
  return stem !== base && stem.length >= 4 && /[A-Z]{2}|[-_]/.test(stem) ? hide(named, stem, 'g') : named;
}

function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** Up to QUIZ_LENGTH questions, or none while the tour is still being written or has fewer than 3 files. */
export function tourQuiz(s: TourState, rand: () => number = Math.random): TourQuestion[] {
  if (s.streaming || s.steps.length < 3) return [];
  const usable = s.steps
    .map((step, i) => ({ i, draft: step.draft, clue: hideName(firstSentence(step.what), step.path) }))
    .filter((c) => !c.draft && c.clue.length >= 15);
  return shuffle(usable, rand)
    .slice(0, QUIZ_LENGTH)
    .sort((a, b) => a.i - b.i)
    .map(({ i, clue }) => {
      const others = shuffle(s.steps.map((_, j) => j).filter((j) => j !== i), rand).slice(0, CHOICES - 1);
      return { step: i, clue, choices: shuffle([i, ...others], rand) };
    });
}
