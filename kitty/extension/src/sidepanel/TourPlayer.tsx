// "Play tour": Kitty reads the tour aloud and opens each file, with captions and playback controls.
import { useEffect, useRef } from 'preact/hooks';
import { RATES } from '../shared/narration';
import type { TourState } from '../shared/tour';
import { Icon } from '../shared/Icon';
import { useNarrator } from './useNarrator';

export function TourPlayer({ state }: { state: TourState }) {
  const { view, voices, voice, prefs, savePrefs, play, pause, replay, stop, goTo } = useNarrator(state);
  const captions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // scroll only the captions box, never the whole panel
    const box = captions.current;
    const now = box?.querySelector<HTMLElement>('.now');
    if (box && now) box.scrollTop = now.offsetTop - box.clientHeight / 3;
  }, [view]);
  if (voices.length === 0) return null;
  if (view.status === 'idle') {
    return (
      <div class="row player" data-kitty="tour-player">
        <button class="small" onClick={() => void play()}><Icon name="play" size={12} /> Play tour</button>
        <span class="muted small">Kitty reads it aloud and opens each file.</span>
      </div>
    );
  }
  const running = view.status === 'playing' || view.status === 'waiting';
  const n = state.currentIndex;
  return (
    <section class="player open" data-kitty="tour-player" data-status={view.status} aria-label="Narrated tour">
      <div class="captions" data-kitty="captions" ref={captions}>
        {view.status === 'waiting' && <p class="muted">Waiting for the next step…</p>}
        {view.status === 'error' && <p class="warn">Your browser couldn't play this voice. Try another one.</p>}
        {view.lines.map((l, i) => <span key={i} class={i === view.line ? 'now' : ''}>{l} </span>)}
      </div>
      <div class="row">
        <button class="ghost small" disabled={n === 0} onClick={() => void goTo(n - 1)}>Back</button>
        {running ? <button class="small" onClick={pause}>Pause</button> : <button class="small" onClick={() => void play()}>Play</button>}
        <button class="ghost small" disabled={n >= state.steps.length - 1} onClick={() => void goTo(n + 1)}>Next</button>
        <button class="ghost small" onClick={replay}>Replay step</button>
        <button class="ghost small" onClick={stop}>Stop</button>
        <span class="muted small">Step {n + 1} of {state.steps.length}</span>
      </div>
      <div class="row">
        <select aria-label="Speed" value={String(prefs.rate)} onChange={(e) => savePrefs({ ...prefs, rate: Number((e.target as HTMLSelectElement).value) })}>
          {RATES.map((r) => <option key={r} value={String(r)}>{r}x</option>)}
        </select>
        <select aria-label="Voice" value={voice?.voiceURI} onChange={(e) => savePrefs({ ...prefs, voice: (e.target as HTMLSelectElement).value })}>
          {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
        </select>
      </div>
    </section>
  );
}
