// First-contribution guide: the progress kept for each issue, and which steps the page you are on shows you have done
// (so you don't tick them by hand).

export interface FirstPrIssue {
  repo: string;
  number: number;
}

/** An issue's checklist: its ticks, and what the commands below the steps need. */
export interface FirstPrProgress {
  done: Record<string, boolean>;
  issue?: FirstPrIssue & { title: string; url: string; defaultBranch: string };
  login?: string;
}

/** What is stored: the checklist on screen, and those of the other issues by `issueKey`. */
export interface FirstPr extends FirstPrProgress {
  others?: Record<string, FirstPrProgress>;
}

/** The same number in two repositories is two issues. GitHub ignores case in repository names. */
export const issueKey = (issue: FirstPrIssue | undefined): string => (issue ? `${issue.repo.toLowerCase()}#${issue.number}` : '');

/** Puts an issue's checklist on screen with its own ticks, and sets the current one aside. */
export function pickIssue(state: FirstPr, issue: NonNullable<FirstPrProgress['issue']>, login: string | undefined): FirstPr {
  const { others = {}, ...current } = state;
  const key = issueKey(issue);
  if (issueKey(current.issue) === key) return state;
  const { [key]: saved, ...rest } = others;
  // steps ticked before any issue was picked belong to the first one that is
  const before = saved ?? (current.issue ? undefined : current);
  const user = login ?? before?.login;
  return {
    done: { ...before?.done, pick: true },
    issue,
    ...(user ? { login: user } : {}),
    others: current.issue ? { ...rest, [issueKey(current.issue)]: current } : rest,
  };
}

/** Ticks steps of one issue. Does nothing when another issue is on screen by now. */
export function tickSteps(state: FirstPr, issue: FirstPrIssue | undefined, ids: readonly string[]): FirstPr {
  if (issueKey(state.issue) !== issueKey(issue) || ids.every((id) => state.done[id])) return state;
  return { ...state, done: { ...state.done, ...Object.fromEntries(ids.map((id) => [id, true])) } };
}

/** Clears the checklist on screen and keeps those of the other issues. */
export const startOver = (state: FirstPr): FirstPr => ({ done: {}, ...(state.others ? { others: state.others } : {}) });

/** Steps the GitHub page at `href` proves are done. */
export function stepsDoneBy(href: string, issue: FirstPrIssue | undefined, login: string | undefined): string[] {
  if (!issue) return [];
  let path: string;
  try {
    const u = new URL(href);
    if (u.hostname !== 'github.com') return [];
    path = u.pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return [];
  }
  const repo = issue.repo.toLowerCase();
  const name = repo.split('/')[1] ?? '';
  const done: string[] = [];
  if (path === `/${repo}/issues/${issue.number}`) done.push('pick');
  // your fork: github.com/<you>/<repo>
  const fork = login && name ? `/${login.toLowerCase()}/${name}` : undefined;
  if (fork && (path === fork || path.startsWith(`${fork}/`))) done.push('pick', 'fork');
  // a compare page or a pull request in the project means the branch was pushed
  if (path.startsWith(`/${repo}/compare/`) || (fork && path.startsWith(`${fork}/compare/`))) done.push('pick', 'fork', 'branch', 'change', 'commit');
  if (new RegExp(`^/${repo.replace(/[.]/g, '\\.')}/pull/\\d+`).test(path)) done.push('pick', 'fork', 'branch', 'change', 'commit', 'push');
  return [...new Set(done)];
}
