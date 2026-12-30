// "Check what you learned" under a finished tour: which file does what, with a link back to any step you missed.
import { useMemo, useState } from 'preact/hooks';
import { tourQuiz } from '../shared/tour-quiz';
import type { TourState } from '../shared/tour';
import { Icon } from '../shared/Icon';
import { openStep } from './TourView';

export function TourQuiz({ state }: { state: TourState }) {
  const [round, setRound] = useState(0);
  const questions = useMemo(() => tourQuiz(state), [state.owner, state.repo, state.sha, state.streaming, state.steps.length, round]);
  const [picked, setPicked] = useState<Record<number, number>>({});
  if (questions.length === 0) return null;
  const done = questions.every((q) => picked[q.step] !== undefined);
  const missed = questions.filter((q) => picked[q.step] !== undefined && picked[q.step] !== q.step);
  const name = (i: number): string => state.steps[i]?.path ?? '';
  return (
    <details class="tour-quiz" data-kitty="tour-quiz">
      <summary>Check what you learned ({questions.length} questions)</summary>
      {questions.map((q, n) => {
        const p = picked[q.step];
        return (
          <div class="quiz-q" key={`${round}-${q.step}`}>
            <p><strong>{n + 1}. Which file is this?</strong> {q.clue}</p>
            {q.choices.map((c) => {
              const cls = p === undefined ? '' : c === q.step ? 'right' : c === p ? 'wrong' : '';
              return (
                <button key={c} class={`choice ${cls}`} disabled={p !== undefined} onClick={() => setPicked({ ...picked, [q.step]: c })}>
                  <code>{name(c)}</code>
                </button>
              );
            })}
            <div class="small" role="status">
              {p !== undefined && (p === q.step
                ? `Correct. ${name(q.step)}`
                : `Incorrect. The correct file is ${name(q.step)}. ${state.steps[q.step]?.what}`)}
            </div>
          </div>
        );
      })}
      {done && (
        <div data-kitty="tour-quiz-result">
          <p>
            <Icon name={missed.length === 0 ? 'check-circle' : 'info'} size={12} />{' '}
            {questions.length - missed.length} of {questions.length} right.{missed.length === 0 ? ' You know your way around this repo.' : ' Have another look at:'}
          </p>
          {missed.length > 0 && (
            <ul>
              {missed.map((q) => (
                <li key={q.step}><button class="ghost small" onClick={() => void openStep(state, q.step)}>Step {q.step + 1}: {state.steps[q.step]?.title}</button></li>
              ))}
            </ul>
          )}
          <button class="ghost small" onClick={() => { setPicked({}); setRound(round + 1); }}>New questions</button>
        </div>
      )}
    </details>
  );
}
