// The running repo tour, shown at the top of the chat: summary, stack, clickable steps (open or ask about each),
// how to run / contribute, tips.
import { useEffect, useState } from 'preact/hooks';
import { openCopilot } from './chat-helpers';
import { contextPack, contextPackFilename } from '../shared/context-pack';
import { HOSTED_SERVER_URL } from '../shared/config';
import { contributionPlan } from '../shared/contribute';
import { stepUrl } from '../shared/github-page';
import { Markdown } from '../shared/Markdown';
import { TOUR_STATE_KEY, tourBadge, tourPageUrl, withIndex, type TourState } from '../shared/tour';
import { Icon } from '../shared/Icon';
import { TourPlayer } from './TourPlayer';
import { TourQuiz } from './TourQuiz';

export async function openStep(state: TourState, i: number): Promise<void> {
  const next = withIndex(state, i);
  await chrome.storage.session.set({ [TOUR_STATE_KEY]: next });
  const step = next.steps[next.currentIndex];
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id !== undefined && step) await chrome.tabs.update(tab.id, { url: stepUrl(next, next.sha, step.path) });
}

/** Copy a link to a step's file at the tour's commit. If the clipboard is blocked, show the link to copy by hand. */
function StepLink({ state, path }: { state: TourState; path: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const url = stepUrl(state, state.sha, path);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      setResult('copied');
      setTimeout(() => setResult(null), 1500);
    } catch {
      setResult('failed');
    }
  };
  return (
    <>
      <button class="ask-step ghost" title="Copy a link to this version of the file" data-kitty="copy-step-link" onClick={() => void copy()}>{result === 'copied' ? 'Copied' : 'Copy link'}</button>
      {result === 'failed' && (
        <label class="step-link small">
          Couldn't copy. Copy this link yourself:
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

/** Copy or download the tour as a brief for an AI assistant. */
function ContextPack({ state }: { state: TourState }) {
  const [copied, setCopied] = useState(false);
  const md = (): string => contextPack(state);
  const download = (): void => {
    const url = URL.createObjectURL(new Blob([md()], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = contextPackFilename(state);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section class="context-pack" data-kitty="context-pack">
      <p class="small">Using an AI assistant on this repo? Give it this summary first.</p>
      <div class="row">
        <button class="small" disabled={state.streaming} onClick={() => void navigator.clipboard.writeText(md()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
          {copied ? 'Copied' : 'Copy context for your AI'}
        </button>
        <button class="ghost small" disabled={state.streaming} onClick={download}>Download .md</button>
        <button class="ghost small" disabled={state.streaming} data-kitty="context-copilot" onClick={() => void openCopilot(`${md()}\n\nUsing the context above, help me with: `)}><Icon name="copilot" size={12} /> Ask Copilot with this context</button>
      </div>
      {state.streaming && <p class="muted small">Ready when Kitty finishes the tour.</p>}
    </section>
  );
}

/** Share a finished repo tour as a web page, or as a badge for the project's README. */
function ShareTour({ state }: { state: TourState }) {
  const [copied, setCopied] = useState('');
  const copy = (what: string, text: string): void =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(''), 1500);
    });
  const { meta } = state.result;
  if (state.streaming || meta.issue || meta.pr) return null;
  return (
    <section data-kitty="share-tour">
      <p class="small">Share this tour (public repositories only).</p>
      <div class="row">
        <button class="ghost small" onClick={() => copy('link', tourPageUrl(HOSTED_SERVER_URL, state))}>{copied === 'link' ? 'Copied' : 'Copy link'}</button>
        <button class="ghost small" onClick={() => copy('badge', tourBadge(HOSTED_SERVER_URL, state))}>{copied === 'badge' ? 'Copied' : 'Copy README badge'}</button>
      </div>
    </section>
  );
}

export function TourPanel({ state, onAsk }: { state: TourState; onAsk: (index: number) => void }) {
  const { tour, meta } = state.result;
  const n = state.currentIndex;
  const issue = meta.issue;
  const plan = issue ? contributionPlan({ owner: meta.owner, repo: meta.repo, defaultBranch: meta.defaultBranch ?? 'main', issue, login: state.login }) : null;
  const [stepQuery, setStepQuery] = useState('');
  useEffect(() => {
    setStepQuery('');
  }, [meta.owner, meta.repo]);
  const needle = stepQuery.trim().toLowerCase();
  const visibleSteps = tour.steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => !needle || step.path.toLowerCase().includes(needle) || step.title.toLowerCase().includes(needle));
  return (
    <>
    <TourPlayer state={state} />
    <details class="tour-panel" data-kitty="tour-panel" open={issue ? true : undefined}>
      <summary>
        {meta.pr ? (
          <><Icon name="git-pull-request" /> Changes in <strong>PR #{meta.pr.number}</strong> · step {n + 1} of {state.steps.length}</>
        ) : issue ? (
          <><Icon name="tools" /> Fixing <strong>#{issue.number}</strong> in {meta.owner}/{meta.repo} · step {n + 1} of {state.steps.length}</>
        ) : (
          <><Icon name="location" /> Tour of <strong>{meta.owner}/{meta.repo}</strong> · step {n + 1} of {state.steps.length}</>
        )}
      </summary>
      {issue && plan && (
        <section class="fix-plan" data-kitty="fix-plan">
          <p><a href={issue.url} target="_blank" rel="noopener noreferrer"><strong>#{issue.number} {issue.title}</strong></a></p>
          <h4>Your git commands</h4>
          <Markdown text={['```bash', plan.commands, '```'].join('\n')} sources={[]} />
          <p class="small">
            Then <a href={plan.prUrl} target="_blank" rel="noopener noreferrer">open the pull request</a> and run Kitty's pre-flight check on it.
            {!state.login && ' Replace YOUR-USERNAME with your GitHub username (sign in on github.com and Kitty fills it in).'}
          </p>
          <h4>The plan</h4>
          <p class="pre">{tour.how_to_contribute}</p>
        </section>
      )}
      {meta.partial && <p class="badge">Large repo: partial tour (GitHub returned only part of the file list).</p>}
      <p>{tour.summary}</p>
      {tour.stack.length > 0 && <p class="stack">{tour.stack.map((s) => <span key={s}>{s}</span>)}</p>}
      <div class="row" data-kitty="step-filter">
        <input
          type="search"
          aria-label="Filter tour steps"
          placeholder="Filter steps by file path or title"
          value={stepQuery}
          onInput={(e) => setStepQuery(e.currentTarget.value)}
        />
        {stepQuery && (
          <button class="ghost small" type="button" onClick={() => setStepQuery('')}>Clear</button>
        )}
      </div>
      {visibleSteps.length === 0 ? (
        <p class="muted small" data-kitty="step-filter-empty">No steps match "{stepQuery.trim()}".</p>
      ) : (
        <ol class="steps">
          {visibleSteps.map(({ step: s, index: i }) => (
            <li key={s.path} value={i + 1} class={i === n ? 'current' : ''}>
              <div class="step-row">
                <span class="step-num" data-kitty="step-num">{i + 1}.</span>
                <button class="step" title="Open this file" onClick={() => void openStep(state, i)}>
                  <strong>{s.title}</strong>
                  <code>{s.path}</code>
                </button>
                <button class="ask-step ghost" title="Ask about this step" onClick={() => onAsk(i)}>Ask</button>
                <StepLink state={state} path={s.path} />
              </div>
            </li>
          ))}
        </ol>
      )}
      <details>
        <summary>How to run</summary>
        {meta.pr ? <Markdown text={tour.how_to_run} sources={[]} /> : <p class="pre">{tour.how_to_run}</p>}
      </details>
      <details>
        <summary>{issue ? 'Tips for this issue' : 'How to contribute'}</summary>
        {!issue && <p class="pre">{tour.how_to_contribute}</p>}
        {tour.good_first_issue_tips.length > 0 && <ul>{tour.good_first_issue_tips.map((t) => <li key={t}>{t}</li>)}</ul>}
      </details>
      <ContextPack state={state} />
      <TourQuiz state={state} />
      <ShareTour state={state} />
      <p class="muted small">Commit {meta.sha.slice(0, 7)} · {meta.provider}{meta.cached ? ' · cached' : ''}</p>
    </details>
    </>
  );
}
