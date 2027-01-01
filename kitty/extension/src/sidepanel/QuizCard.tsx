// One quiz question with shuffled choices, the right answer highlighted, and why a wrong pick is wrong.
// Also: useLocal, a tiny chrome.storage.local-backed state hook shared by the learning views.
import { useEffect, useRef, useState } from 'preact/hooks';
import { wrongNote } from '../shared/quiz-notes';
import type { Skill } from '../shared/skills';
import { Icon } from '../shared/Icon';

/** The stored value, a setter (a function gets the latest value), and whether the stored value has been read yet. */
export function useLocal<T>(key: string, initial: T): [T, (v: T | ((latest: T) => T)) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef<T>(initial);
  const show = (v: T): void => {
    latest.current = v;
    setValue(() => v);
  };
  useEffect(() => {
    void chrome.storage.local.get(key).then((r) => {
      if (r[key] !== undefined) show(r[key] as T);
      setLoaded(true);
    });
    const onChange = (c: Record<string, chrome.storage.StorageChange>, area: string): void => {
      if (area === 'local' && key in c) show((c[key]?.newValue as T | undefined) ?? initial);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [key]);
  const set = (v: T | ((latest: T) => T)): void => {
    const next = typeof v === 'function' ? (v as (latest: T) => T)(latest.current) : v;
    if (typeof v === 'function' && next === latest.current) return;
    show(next);
    void chrome.storage.local.set({ [key]: next });
  };
  return [value, set, loaded];
}

const shuffle = (xs: readonly string[]): string[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j] as string, a[i] as string];
  }
  return a;
};

export function QuizCard({ skill, choices: given, label, onAnswer }: { skill: Skill; choices?: string[]; label?: string; onAnswer: (correct: boolean) => void }) {
  const [choices] = useState(() => given ?? shuffle(skill.quiz.choices));
  const [picked, setPicked] = useState<string | null>(null);
  const right = skill.quiz.choices[0];
  const note = picked && picked !== right ? wrongNote(skill.id, skill.quiz.choices, picked) : undefined;
  return (
    <div class="quiz-q" data-kitty="quiz-card">
      <p><strong>{label}{skill.quiz.q}</strong></p>
      {choices.map((c) => {
        const cls = picked === null ? '' : c === right ? 'right' : c === picked ? 'wrong' : '';
        return (
          <button key={c} class={`choice ${cls}`} disabled={picked !== null} onClick={() => { setPicked(c); onAnswer(c === right); }}>{c}</button>
        );
      })}
      {picked !== null && (
        <p class="small muted">
          <Icon name={picked === right ? 'check-circle' : 'x-circle'} size={12} /> {picked === right ? '' : note ? `${note} ` : ''}{skill.quiz.why}
        </p>
      )}
    </div>
  );
}
