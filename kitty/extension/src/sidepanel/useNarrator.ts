// Connects the tour narrator to Chrome's speech, the tour in storage and the tab being toured.
import { useEffect, useRef, useState } from 'preact/hooks';
import { stepUrl } from '../shared/github-page';
import { NARRATION_KEY, narrationPrefs, pickVoice, usableVoices, type NarrationPrefs } from '../shared/narration';
import { Narrator, type NarratorView } from '../shared/narrator';
import { TOUR_STATE_KEY, withIndex, type TourState } from '../shared/tour';

function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const load = (): void => setVoices(usableVoices(speechSynthesis.getVoices()));
    load();
    speechSynthesis.addEventListener('voiceschanged', load); // Chrome loads the list late
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  return voices;
}

export function useNarrator(tour: TourState) {
  const voices = useVoices();
  const [prefs, setPrefs] = useState<NarrationPrefs>({ rate: 1 });
  const [view, setView] = useState<NarratorView>({ status: 'idle', lines: [], line: 0 });
  const voice = pickVoice(voices, prefs.voice);
  // the narrator lives across renders, so it reads the latest values from here
  const latest = useRef({ tour, voice, rate: prefs.rate });
  latest.current = { tour, voice, rate: prefs.rate };
  const tabId = useRef<number | undefined>(undefined);
  /** Kept so the browser doesn't drop the utterance (and its end event) while it is being spoken. */
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);

  const open = async (i: number): Promise<void> => {
    const next = withIndex(latest.current.tour, i);
    await chrome.storage.session.set({ [TOUR_STATE_KEY]: next });
    const step = next.steps[next.currentIndex];
    if (tabId.current === undefined || !step) return;
    // only move the tab the tour was started in, and only while it is still on GitHub
    const tab = await chrome.tabs.get(tabId.current).catch(() => null);
    const url = stepUrl(next, next.sha, step.path);
    if (tab?.url?.startsWith('https://github.com/') && tab.url.split('#')[0] !== url) await chrome.tabs.update(tabId.current, { url });
  };

  const ref = useRef<Narrator | null>(null);
  ref.current ??= new Narrator({
    speak: (text, onEnd, onError) => {
      const { voice: v, rate } = latest.current;
      if (!v) return onError();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = v;
      u.lang = v.lang;
      u.rate = rate;
      u.onend = onEnd;
      u.onerror = onError;
      utterance.current = u;
      speechSynthesis.speak(u);
    },
    cancel: () => speechSynthesis.cancel(),
    open: (i) => void open(i),
    onChange: setView,
  });
  const narrator = ref.current;

  useEffect(() => narrator.update(tour), [tour]);
  useEffect(() => narrator.refresh(), [prefs.rate, voice?.voiceURI]);
  useEffect(() => {
    void chrome.storage.local.get(NARRATION_KEY).then((r) => setPrefs(narrationPrefs(r[NARRATION_KEY])));
    return () => narrator.stop();
  }, []);

  const savePrefs = (p: NarrationPrefs): void => {
    setPrefs(p);
    void chrome.storage.local.set({ [NARRATION_KEY]: p });
  };
  const play = async (): Promise<void> => {
    if (view.status === 'idle') tabId.current = (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
    narrator.play();
  };
  return {
    view, voices, voice, prefs, savePrefs, play,
    pause: () => narrator.pause(),
    replay: () => narrator.replay(),
    stop: () => narrator.stop(),
    goTo: open,
  };
}
