// Plays a tour aloud, one sentence at a time, and opens each next file itself. Pausing cancels the current sentence and
// resuming repeats it, which is more reliable than speechSynthesis.pause(). Speech and navigation are passed in.
import { closingLines, stepLines } from './narration';
import type { TourState } from './tour';

export interface NarratorDeps {
  /** Say one sentence; call one of the callbacks when it is over. */
  speak(text: string, onEnd: () => void, onError: () => void): void;
  cancel(): void;
  open(index: number): void;
  onChange(view: NarratorView): void;
}

export type NarratorStatus = 'idle' | 'playing' | 'waiting' | 'paused' | 'error';
export interface NarratorView {
  status: NarratorStatus;
  lines: string[];
  line: number;
}

const IDLE: NarratorView = { status: 'idle', lines: [], line: 0 };

const sameTour = (a: TourState, b: TourState): boolean =>
  a.owner === b.owner &&
  a.repo === b.repo &&
  a.sha === b.sha &&
  a.result.meta.issue?.number === b.result.meta.issue?.number &&
  a.result.meta.pr?.number === b.result.meta.pr?.number;

export class Narrator {
  private view = IDLE;
  private tour: TourState | null = null;
  /** The file being narrated (steps can be reordered while a tour streams). */
  private path = '';
  private closing = false;
  /** Bumped whenever speech is interrupted, so callbacks of cancelled sentences are ignored. */
  private turn = 0;

  constructor(private readonly deps: NarratorDeps) {}

  /** The tour changed: new steps, a finished note, another step chosen, or another tour. */
  update(tour: TourState | null): void {
    const prev = this.tour;
    this.tour = tour;
    if (this.view.status === 'idle') return;
    if (!tour || (prev && !sameTour(prev, tour))) return this.stop();
    const path = tour.steps[tour.currentIndex]?.path ?? '';
    if (path !== this.path) {
      this.closing = false;
      if (this.view.status === 'playing' || this.view.status === 'waiting') this.startStep();
      else this.rewind(this.view.status);
    } else if (this.view.status === 'waiting') {
      if (this.view.lines.length === 0) this.startStep();
      else this.advance(); // the step was read and the next one wasn't written yet
    }
  }

  play(): void {
    if (!this.tour || this.view.status === 'playing' || this.view.status === 'waiting') return;
    if (this.view.lines.length > 0) return this.say();
    this.closing = false;
    this.deps.open(this.tour.currentIndex);
    this.startStep();
  }

  pause(): void {
    if (this.view.status !== 'playing' && this.view.status !== 'waiting') return;
    this.interrupt();
    this.set({ ...this.view, status: 'paused' });
  }

  /** Restart the current file without navigating, even during the closing lines. */
  replay(): void {
    if (this.view.status === 'idle') return;
    this.closing = false;
    this.startStep();
  }

  stop(): void {
    this.interrupt();
    this.closing = false;
    this.path = '';
    this.set(IDLE);
  }

  /** Start the current sentence again, for a new voice or speed. */
  refresh(): void {
    if (this.view.status === 'playing') this.say();
  }

  private interrupt(): void {
    this.turn += 1;
    this.deps.cancel();
  }

  private set(view: NarratorView): void {
    this.view = view;
    this.deps.onChange(view);
  }

  private rewind(status: NarratorStatus): void {
    this.interrupt();
    this.path = this.tour?.steps[this.tour.currentIndex]?.path ?? '';
    this.set({ status, lines: [], line: 0 });
  }

  private startStep(): void {
    const tour = this.tour;
    const step = tour?.steps[tour.currentIndex];
    if (!tour || !step) return this.stop();
    this.rewind('waiting');
    if (step.draft && tour.streaming) return; // wait for the model's own note on this file
    this.set({ status: 'playing', lines: stepLines(step, tour.currentIndex), line: 0 });
    this.say();
  }

  private say(): void {
    this.interrupt();
    const turn = this.turn;
    const text = this.view.lines[this.view.line];
    if (text === undefined) return this.advance();
    this.set({ ...this.view, status: 'playing' });
    this.deps.speak(
      text,
      () => {
        if (turn !== this.turn) return;
        this.set({ ...this.view, line: this.view.line + 1 });
        this.say();
      },
      () => {
        if (turn !== this.turn) return;
        this.interrupt();
        this.set({ ...this.view, status: 'error' });
      },
    );
  }

  private advance(): void {
    const tour = this.tour;
    if (!tour || this.closing) return this.stop();
    const next = tour.currentIndex + 1;
    if (next < tour.steps.length || tour.streaming) {
      this.set({ ...this.view, status: 'waiting' }); // update() starts the next step once the tour has moved to it
      if (next < tour.steps.length) this.deps.open(next);
      return;
    }
    this.closing = true;
    this.set({ status: 'playing', lines: closingLines(tour), line: 0 });
    this.say();
  }
}
