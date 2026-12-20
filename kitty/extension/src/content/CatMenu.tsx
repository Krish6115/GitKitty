// The cat's menu: at most four actions, chosen for the page you're on (a failed CI run, an issue, a pull request,
// a repository, or anywhere else on GitHub).

export interface MenuActions {
  onCi: () => void;
  onFixIssue: () => void;
  onPreflight: () => void;
  onPrTour: () => void;
  onTour: () => void;
  onResume: () => void;
  onFindIssues: () => void;
  onGuides: () => void;
  onAsk: () => void;
}

export interface MenuItem {
  id: string;
  label: string;
  run: () => void;
}

export interface MenuContext {
  repo: { owner: string; repo: string } | null;
  issueNo: number | null;
  prNo: number | null;
  ciRun: boolean;
  /** A hidden active tour or saved tour of this repo at the same commit, shown as Resume tour (step 4 of 9). */
  resume: { step: number; total: number } | null;
  act: MenuActions;
}

interface Props extends MenuContext {
  chatHint: boolean;
}

/** At most 3 context actions (plus the fixed "Ask Kitty" button = 4 max). */
export function menuItems({ repo, issueNo, prNo, ciRun, resume, act }: MenuContext): MenuItem[] {
  if (!repo) return [];
  const resumeItem: MenuItem[] = resume
    ? [{ id: 'resume-tour', label: `Resume tour (step ${resume.step} of ${resume.total})`, run: act.onResume }]
    : [];
  let pageItems: MenuItem[];
  if (ciRun) {
    pageItems = [
      { id: 'ci-explain', label: 'Why did this fail?', run: act.onCi },
      { id: 'show-me-how', label: 'Show me how…', run: act.onGuides },
    ];
  } else if (issueNo) {
    pageItems = [
      { id: 'fix-this-issue', label: 'Help me fix this issue', run: act.onFixIssue },
      { id: 'start-tour', label: 'Tour this repo', run: act.onTour },
    ];
  } else if (prNo) {
    pageItems = [
      { id: 'preflight', label: 'Check my PR', run: act.onPreflight },
      { id: 'pr-tour', label: 'Tour the changes', run: act.onPrTour },
      { id: 'show-me-how', label: 'Show me how…', run: act.onGuides },
    ];
  } else {
    pageItems = [
      { id: 'start-tour', label: 'Tour this repo', run: act.onTour },
      { id: 'find-issues', label: 'Find a good first issue', run: act.onFindIssues },
      { id: 'show-me-how', label: 'Show me how…', run: act.onGuides },
    ];
  }
  return [...resumeItem, ...pageItems].slice(0, 3);
}

export function CatMenu({ repo, issueNo, prNo, ciRun, chatHint, resume, act }: Props) {
  const name = repo ? `${repo.owner}/${repo.repo}` : '';
  let intro: preact.ComponentChildren;
  if (repo && ciRun) {
    intro = <>This run failed. I can find the error in the log and explain the fix.</>;
  } else if (repo && issueNo) {
    intro = <>Want help fixing <strong>issue #{issueNo}</strong>? I'll walk you through the files to change and give you the exact git commands.</>;
  } else if (repo && prNo) {
    intro = <>I can check <strong>PR #{prNo}</strong> for what maintainers usually send back, or walk you through its changes.</>;
  } else if (repo) {
    intro = <>New to <strong>{name}</strong>? I can walk you through it, find you a first issue, or show you around GitHub.</>;
  } else {
    intro = <>Open a repository for a tour, or ask me anything about Git.</>;
  }
  const items = menuItems({ repo, issueNo, prNo, ciRun, resume, act });
  return (
    <div class="bubble menu">
      <p>{intro}</p>
      <div class="row">
        {items.map((it, i) => (
          <button key={it.id} class={i === 0 ? '' : 'ghost'} data-kitty={it.id} onClick={it.run}>{it.label}</button>
        ))}
        <button class={items.length ? 'ghost' : ''} data-kitty="ask" onClick={act.onAsk}>Ask Kitty a Git question</button>
      </div>
      {chatHint && <p class="hint">Click the Kitty icon in the toolbar to open the chat.</p>}
    </div>
  );
}
