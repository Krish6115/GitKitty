import { describe, expect, it } from 'vitest';
import { closingLines, narrationPrefs, pickVoice, sentences, stepLines, usableVoices } from './narration';
import { Narrator, type NarratorView } from './narrator';
import { startState, withIndex, type TourResult, type TourState, type TourStep } from './tour';

const step = (path: string, draft = false): TourStep => ({ path, title: path, what: `About ${path}.`, why_it_matters: 'It matters.', ...(draft ? { draft } : {}) });
const result = (...steps: TourStep[]): TourResult => ({
  tour: { summary: '', stack: [], steps, how_to_run: 'Run `npm start`.', how_to_contribute: '', good_first_issue_tips: [] },
  meta: { owner: 'a', repo: 'b', sha: 'c', partial: false, cached: false, provider: '', repaired: false, droppedSteps: [], unreadableFiles: 0 },
});

describe('sentences', () => {
  it('drops Markdown and keeps identifiers, file names and abbreviations whole', () => {
    expect(sentences('**Runs** `src/main.ts` and my_func. See [the docs](https://x.y/z).\n- Uses e.g. Vite.')).toEqual([
      'Runs src/main.ts and my_func.',
      'See the docs.',
      'Uses e.g. Vite.',
    ]);
    expect(sentences('```bash\nnpm i\n```\n\n---')).toEqual(['npm i']);
  });
  it('splits very long text without losing words', () => {
    const long = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
    expect(sentences(long).length).toBeGreaterThan(1);
    expect(sentences(long).join(' ')).toBe(long);
    expect(sentences('x'.repeat(500)).join('')).toHaveLength(500);
  });
  it('reads a step and the closing', () => {
    expect(stepLines(step('README.md'), 0)[0]).toBe('Step 1: README.md.');
    expect(closingLines(startState(result(step('a')))).at(-1)).toBe('Run npm start.');
  });
});

describe('voices and preferences', () => {
  const v = (voiceURI: string, lang: string, localService: boolean, def = false) => ({ voiceURI, name: voiceURI, lang, localService, default: def });
  it('only uses English voices on this computer', () => {
    const ok = usableVoices([v('net', 'en-US', false, true), v('hi', 'hi-IN', true), v('one', 'en-GB', true), v('two', 'en-US', true, true)]);
    expect(ok.map((x) => x.voiceURI)).toEqual(['one', 'two']);
    expect(pickVoice(ok)?.voiceURI).toBe('two');
    expect(pickVoice(ok, 'one')?.voiceURI).toBe('one');
    expect(pickVoice(ok, 'gone')?.voiceURI).toBe('two');
    expect(pickVoice([])).toBeUndefined();
  });
  it('ignores bad saved values', () => {
    expect(narrationPrefs({ rate: 99, voice: 3 })).toEqual({ rate: 1 });
    expect(narrationPrefs({ rate: 1.5, voice: 'x' })).toEqual({ rate: 1.5, voice: 'x' });
  });
});

function setup(tour: TourState) {
  let state = tour;
  const said: string[] = [];
  const opened: number[] = [];
  let view: NarratorView = { status: 'idle', lines: [], line: 0 };
  let pending = { end: (): void => {}, error: (): void => {} };
  const n = new Narrator({
    speak: (t, end, error) => {
      said.push(t);
      pending = { end, error };
    },
    cancel: () => {},
    open: (i) => {
      opened.push(i);
      state = withIndex(state, i);
    },
    onChange: (x) => {
      view = x;
    },
  });
  const set = (s: TourState): void => {
    state = s;
    n.update(s);
  };
  set(tour);
  const end = (times = 1): void => {
    for (let i = 0; i < times; i++) pending.end();
  };
  return { n, said, opened, set, end, get: () => state, view: () => view, pending: () => pending };
}

describe('Narrator', () => {
  it('reads each step, opens the next file, reads how to run, then stops', () => {
    const t = setup(startState(result(step('a'), step('b'))));
    t.n.play();
    t.end(3);
    expect(t.opened).toEqual([0, 1]);
    expect(t.view().status).toBe('waiting');
    t.set(t.get());
    t.end(3);
    expect(t.said.at(-1)).toContain('end of the tour');
    t.end();
    expect(t.said.at(-1)).toBe('Run npm start.');
    t.end();
    expect(t.view().status).toBe('idle');
  });

  it('pauses and repeats the sentence, ignoring the cancelled one', () => {
    const t = setup(startState(result(step('a'))));
    t.n.play();
    t.end();
    const stale = t.pending();
    t.n.pause();
    stale.end();
    expect(t.view()).toMatchObject({ status: 'paused', line: 1 });
    t.n.play();
    expect(t.said.slice(-2)).toEqual(['About a.', 'About a.']);
  });

  it('replays the first step twice without reopening it or advancing twice', () => {
    const t = setup(startState(result(step('a'), step('b'))));
    t.n.play();
    t.end();
    const original = t.pending();
    t.n.replay();
    const firstReplay = t.pending();
    t.n.replay();
    original.error();
    firstReplay.end();
    expect(t.view()).toMatchObject({ status: 'playing', line: 0 });
    expect(t.said.slice(-2)).toEqual(['Step 1: a.', 'Step 1: a.']);
    expect(t.opened).toEqual([0]);
    t.end(3);
    expect(t.opened).toEqual([0, 1]);
    t.set(t.get());
    expect(t.said.at(-1)).toBe('Step 2: b.');
  });

  it('replays the last step from a paused closing and still reads the closing', () => {
    const t = setup(startState(result(step('a'))));
    t.n.play();
    t.end(3);
    t.n.pause();
    t.n.replay();
    expect(t.said.at(-1)).toBe('Step 1: a.');
    t.end(3);
    expect(t.said.at(-1)).toContain('end of the tour');
    expect(t.opened).toEqual([0]);
  });

  it('follows the user to another step, also while paused', () => {
    const t = setup(startState(result(step('a'), step('b'), step('c'))));
    t.n.play();
    t.set(withIndex(t.get(), 2));
    expect(t.said.at(-1)).toBe('Step 3: c.');
    t.n.pause();
    t.set(withIndex(t.get(), 1));
    expect(t.view().status).toBe('paused');
    t.n.play();
    expect(t.said.at(-1)).toBe('Step 2: b.');
  });

  it('waits for steps that are still being written', () => {
    const t = setup({ ...startState(result(step('a', true))), streaming: true });
    t.n.play();
    expect(t.view().status).toBe('waiting');
    expect(t.said).toEqual([]);
    t.set({ ...t.get(), steps: [step('a')] });
    t.end(3);
    expect(t.view().status).toBe('waiting');
    t.set({ ...t.get(), steps: [step('a'), step('b')] });
    expect(t.opened.at(-1)).toBe(1);
    t.set(t.get());
    expect(t.said.at(-1)).toBe('Step 2: b.');
  });

  it('can pause while waiting and carry on', () => {
    const t = setup({ ...startState(result(step('a', true))), streaming: true });
    t.n.play();
    t.n.pause();
    t.set({ ...t.get(), steps: [step('a')] });
    expect(t.said).toEqual([]);
    t.n.play();
    expect(t.said).toEqual(['Step 1: a.']);
  });

  it('stops on another tour or when the tour ends, and reports a failed voice', () => {
    const t = setup(startState(result(step('a'))));
    t.n.play();
    t.pending().error();
    expect(t.view().status).toBe('error');
    t.n.play();
    expect(t.view().status).toBe('playing');
    t.set({ ...t.get(), repo: 'other' });
    expect(t.view().status).toBe('idle');
    t.n.play();
    t.n.update(null);
    expect(t.view().status).toBe('idle');
  });
});
