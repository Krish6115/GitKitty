// What Kitty says on a narrated tour: step notes as plain spoken sentences, and which voices it may use.
import type { TourState, TourStep } from './tour';

const MAX_SENTENCE = 220;

/** Markdown to plain text that sounds right when read aloud. */
export const spokenText = (md: string): string =>
  md
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'the linked page')
    .replace(/^\s*(#{1,6}|[-*+]|\d+\.|>)\s+/gm, '')
    .replace(/[`*]|~~/g, '');

function splitLong(s: string): string[] {
  const out: string[] = [];
  let rest = s;
  while (rest.length > MAX_SENTENCE) {
    const at = rest.lastIndexOf(' ', MAX_SENTENCE);
    const cut = at > 0 ? at : MAX_SENTENCE;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  return rest ? [...out, rest] : out;
}

/** Short pieces: they make good captions, and Chrome can cut off a very long utterance. */
export const sentences = (md: string): string[] =>
  spokenText(md)
    .split(/\n+/)
    .flatMap((line) => line.trim().split(/(?<=[.!?])(?<!\b(?:e\.g|i\.e|vs|etc)\.)\s+(?=["'(]?[A-Z0-9])/))
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s))
    .flatMap(splitLong);

export function stepLines(step: TourStep, index: number): string[] {
  const title = step.title.trim();
  const heading = `Step ${index + 1}: ${title}${/[.!?]$/.test(title) ? '' : '.'}`;
  return [...sentences(heading), ...sentences(step.what), ...sentences(step.why_it_matters)];
}

/** After the last step: how to run the project. */
export function closingLines(s: TourState): string[] {
  const run = sentences(s.result.tour.how_to_run);
  return run.length > 0 ? ["That's the end of the tour. Here is how to run it.", ...run] : ["That's the end of the tour."];
}

export type VoiceInfo = Pick<SpeechSynthesisVoice, 'voiceURI' | 'name' | 'lang' | 'localService' | 'default'>;

/** English voices that run on this computer, so nothing is sent to an online speech service. */
export const usableVoices = <T extends VoiceInfo>(voices: readonly T[]): T[] =>
  voices.filter((v) => v.localService && /^en\b/i.test(v.lang));

export const pickVoice = <T extends VoiceInfo>(voices: readonly T[], saved?: string): T | undefined =>
  voices.find((v) => v.voiceURI === saved) ?? voices.find((v) => v.default) ?? voices[0];

export const RATES = [0.75, 1, 1.25, 1.5, 2];
export const NARRATION_KEY = 'kitty:narration';
export interface NarrationPrefs {
  rate: number;
  voice?: string;
}

export function narrationPrefs(raw: unknown): NarrationPrefs {
  const p = (raw ?? {}) as Partial<NarrationPrefs>;
  return { rate: RATES.includes(p.rate as number) ? (p.rate as number) : 1, ...(typeof p.voice === 'string' ? { voice: p.voice } : {}) };
}
