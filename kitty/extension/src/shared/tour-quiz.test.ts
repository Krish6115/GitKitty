import { describe, expect, it } from 'vitest';
import { startState, type TourResult, type TourStep } from './tour';
import { firstSentence, hideName, tourQuiz } from './tour-quiz';

const step = (path: string, what = `Handles the ${path.split('/').pop()} part of the app. More detail.`, draft = false): TourStep =>
  ({ path, title: path, what, why_it_matters: '', ...(draft ? { draft } : {}) });
const state = (...steps: TourStep[]) =>
  startState({
    tour: { summary: '', stack: [], steps, how_to_run: '', how_to_contribute: '', good_first_issue_tips: [] },
    meta: { owner: 'a', repo: 'b', sha: 'c', partial: false, cached: false, provider: '', repaired: false, droppedSteps: [], unreadableFiles: 0 },
  } satisfies TourResult);
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length] as number; };

describe('hideName', () => {
  it('hides the path, the file name and its stem, not other words', () => {
    expect(hideName('src/server.ts starts the server; server.ts reads config.', 'src/server.ts')).toBe('___ starts the server; ___ reads config.');
    expect(hideName('The README explains setup.', 'README.md')).toBe('The ___ explains setup.');
    expect(hideName('Uses package.json scripts.', 'kitty/package.json')).toBe('Uses ___ scripts.');
    expect(firstSentence('Runs **`npm start`** via [docs](x). Then more.')).toBe('Runs npm start via docs.');
    expect(hideName('Runs vite.', 'vite.config.ts')).toBe('Runs vite.');
  });
});

describe('tourQuiz', () => {
  const four = state(step('README.md'), step('src/index.ts'), step('src/app.ts'), step('test/app.test.ts'));
  it('asks three questions in tour order, each with the right file and three others from the tour', () => {
    const qs = tourQuiz(four, seq(0.9, 0.1, 0.5, 0.3));
    expect(qs).toHaveLength(3);
    expect(qs.map((q) => q.step)).toEqual([...qs.map((q) => q.step)].sort((a, b) => a - b));
    for (const q of qs) {
      expect(q.choices).toContain(q.step);
      expect(new Set(q.choices).size).toBe(4);
      expect(q.clue).not.toMatch(/index\.ts|app\.ts|README/);
    }
  });
  it('uses fewer choices on a three-file tour', () => {
    expect(tourQuiz(state(step('a.ts'), step('b.ts'), step('c.ts')))[0]?.choices).toHaveLength(3);
  });
  it('skips short tours, tours still being written, drafts and empty notes', () => {
    expect(tourQuiz(state(step('a.ts'), step('b.ts')))).toEqual([]);
    expect(tourQuiz({ ...four, streaming: true })).toEqual([]);
    const qs = tourQuiz(state(step('a.ts', '', false), step('b.ts', undefined, true), step('c.ts'), step('d.ts')));
    expect(qs.map((q) => q.step).sort()).toEqual([2, 3]);
  });
});
