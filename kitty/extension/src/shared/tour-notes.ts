// Private per-step notes stored locally in chrome.storage.local (keyed by repo and file path, never sent to the server).
export const TOUR_NOTES_KEY = 'kitty:tour-notes';
export const MAX_NOTE_LENGTH = 500;
export const MAX_NOTE_REPOS = 50;

export interface RepoTourNotes {
  notes: Record<string, string>;
  updatedAt: number;
}
export type TourNotesStore = Record<string, RepoTourNotes>;

export const repoKeyOf = (owner: string, repo: string): string => `${owner}/${repo}`.toLowerCase();

/** Clamp a note to MAX_NOTE_LENGTH characters. */
export const clampNote = (text: string): string => text.slice(0, MAX_NOTE_LENGTH);

/** Return the stored notes map (filePath -> text) for one repo. */
export const notesForRepo = (all: TourNotesStore, owner: string, repo: string): Record<string, string> =>
  all[repoKeyOf(owner, repo)]?.notes ?? {};

/**
 * Save, update, or delete (when blank/whitespace) a private note for a repo file path.
 * Keeps at most the MAX_NOTE_REPOS most recently edited repositories.
 */
export function setStepNote(
  all: TourNotesStore,
  owner: string,
  repo: string,
  path: string,
  rawText: string,
  now: number,
): TourNotesStore {
  const key = repoKeyOf(owner, repo);
  const clamped = clampNote(rawText);
  const trimmed = clamped.trim();
  const next: TourNotesStore = { ...all };
  const existing = { ...(all[key]?.notes ?? {}) };

  if (!trimmed) {
    delete existing[path];
    if (Object.keys(existing).length === 0) {
      delete next[key];
      return next;
    }
    next[key] = { notes: existing, updatedAt: now };
    return next;
  }

  existing[path] = clamped;
  next[key] = { notes: existing, updatedAt: now };
  const keep = Object.entries(next)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, MAX_NOTE_REPOS);
  return Object.fromEntries(keep);
}

/** Format a step note as a Markdown sub-bullet, collapsing newlines so it stays inside the list. */
export const formatNoteMarkdown = (note: string): string => {
  const clean = note.replace(/\s+/g, ' ').trim();
  return clean ? `   - Note: ${clean}` : '';
};

let storeQueue: Promise<void> = Promise.resolve();

async function loadAllNotes(): Promise<TourNotesStore> {
  return ((await chrome.storage.local.get(TOUR_NOTES_KEY))[TOUR_NOTES_KEY] as TourNotesStore | undefined) ?? {};
}

/** Load notes after any queued writes settle so callers do not observe a half-flushed edit. */
export async function loadRepoNotes(owner: string, repo: string): Promise<Record<string, string>> {
  await storeQueue;
  return notesForRepo(await loadAllNotes(), owner, repo);
}

/**
 * Persist a step note update, serializing concurrent read-modify-write operations on the store
 * so rapid edits to different paths cannot overwrite each other.
 */
export function saveStepNote(owner: string, repo: string, path: string, text: string): Promise<Record<string, string>> {
  const run = storeQueue.then(async () => {
    const next = setStepNote(await loadAllNotes(), owner, repo, path, text, Date.now());
    await chrome.storage.local.set({ [TOUR_NOTES_KEY]: next });
    return notesForRepo(next, owner, repo);
  });
  storeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
