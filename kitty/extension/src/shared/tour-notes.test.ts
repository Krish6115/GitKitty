import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampNote,
  formatNoteMarkdown,
  loadRepoNotes,
  MAX_NOTE_LENGTH,
  MAX_NOTE_REPOS,
  notesForRepo,
  saveStepNote,
  setStepNote,
  TOUR_NOTES_KEY,
  type TourNotesStore,
} from './tour-notes';

describe('tour notes', () => {
  it('saves and reads notes by repo (case-insensitive) and file path', () => {
    const store = setStepNote({}, 'Acme', 'Web', 'src/auth.ts', 'Start of auth flow', 1);
    expect(notesForRepo(store, 'acme', 'web')).toEqual({ 'src/auth.ts': 'Start of auth flow' });
    expect(notesForRepo(store, 'other', 'repo')).toEqual({});
  });

  it('deletes a note when cleared and removes empty repo entries', () => {
    let store = setStepNote({}, 'acme', 'web', 'src/a.ts', 'first', 1);
    store = setStepNote(store, 'acme', 'web', 'src/b.ts', 'second', 2);
    store = setStepNote(store, 'acme', 'web', 'src/a.ts', '   ', 3);
    expect(notesForRepo(store, 'acme', 'web')).toEqual({ 'src/b.ts': 'second' });
    store = setStepNote(store, 'acme', 'web', 'src/b.ts', '', 4);
    expect(store).toEqual({});
  });

  it('clamps notes to MAX_NOTE_LENGTH', () => {
    const long = 'x'.repeat(MAX_NOTE_LENGTH + 40);
    expect(clampNote(long)).toHaveLength(MAX_NOTE_LENGTH);
    const store = setStepNote({}, 'acme', 'web', 'a.ts', long, 1);
    expect(notesForRepo(store, 'acme', 'web')['a.ts']).toHaveLength(MAX_NOTE_LENGTH);
  });

  it('keeps only the MAX_NOTE_REPOS most recently edited repositories', () => {
    let store: TourNotesStore = {};
    for (let i = 0; i < MAX_NOTE_REPOS + 5; i++) {
      store = setStepNote(store, 'org', `repo-${i}`, 'README.md', `note ${i}`, i);
    }
    expect(Object.keys(store)).toHaveLength(MAX_NOTE_REPOS);
    expect(notesForRepo(store, 'org', 'repo-0')).toEqual({});
    expect(notesForRepo(store, 'org', `repo-${MAX_NOTE_REPOS + 4}`)).toEqual({ 'README.md': `note ${MAX_NOTE_REPOS + 4}` });
  });

  it('formats notes as Markdown sub-bullets and skips empty strings', () => {
    expect(formatNoteMarkdown('Ask\nabout this')).toBe('   - Note: Ask about this');
    expect(formatNoteMarkdown('   ')).toBe('');
  });

  describe('serialized storage persistence', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('serializes overlapping saveStepNote calls so rapid edits to two paths do not overwrite each other', async () => {
      let backing: Record<string, unknown> = {};
      const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
      vi.stubGlobal('chrome', {
        storage: {
          local: {
            get: vi.fn(async (key: string) => {
              await tick();
              return key in backing ? { [key]: structuredClone(backing[key]) } : {};
            }),
            set: vi.fn(async (items: Record<string, unknown>) => {
              await tick();
              backing = { ...backing, ...structuredClone(items) };
            }),
          },
        },
      });

      const first = saveStepNote('acme', 'web', 'src/a.ts', 'note A');
      const second = saveStepNote('acme', 'web', 'src/b.ts', 'note B');
      await Promise.all([first, second]);

      expect(await loadRepoNotes('acme', 'web')).toEqual({
        'src/a.ts': 'note A',
        'src/b.ts': 'note B',
      });
      const stored = backing[TOUR_NOTES_KEY] as TourNotesStore;
      expect(stored['acme/web']?.notes).toEqual({
        'src/a.ts': 'note A',
        'src/b.ts': 'note B',
      });
    });
  });
});
