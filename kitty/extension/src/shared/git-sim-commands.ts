// Practice mode commands: a safe subset of Git, run against the tiny model in git-sim.ts.
// Each command returns the new state, what Git would print, and a risk label like Kitty's "Explain this".
import { addCommit, ancestors, clone, headBranch, headId, isAncestor, moveHead, resolve, type SimState } from './git-sim';

export type Risk = 'safe' | 'rewrites_history' | 'can_lose_work';
export interface RunResult {
  state: SimState;
  output: string;
  error?: boolean;
  risk?: Risk;
}

export const PRACTICE_HELP = [
  'edit                        make a change to a file (so there is something to commit)',
  'git status | git log | git reflog',
  'git add .   git commit -m "msg"   git commit --amend',
  'git restore --staged .      unstage all changes and keep your edits',
  'git branch <name> [<start>]   git branch -m <new-name>   git branch -d <name>',
  'git switch <name>   git checkout <ref>',
  'git switch -c <name> [<start>]   git checkout -b <name> [<start>]',
  'git merge [--ff-only] <branch>   git rebase <branch>   git cherry-pick <ref>   git revert <ref>',
  'git reset --soft|--mixed|--hard <ref>     refs: HEAD~1, HEAD@{2}, main, origin/main, c3',
  'git stash [push | list | pop]   git push [origin [<branch>]] [--force | --force-with-lease]',
  'git pull [--rebase]   git fetch',
].join('\n');

const fail = (state: SimState, output: string): RunResult => ({ state, output, error: true });

/** Split a command line, keeping "quoted strings" together. */
export function tokenize(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');
}

function commit(s: SimState, msg: string, amend: boolean): RunResult {
  const head = headId(s);
  if (amend) {
    if (!head) return fail(s, 'fatal: nothing to amend yet.');
    const old = s.commits[head];
    const id = addCommit(s, msg || old?.msg || 'amended', old?.parents ?? []);
    s.staged = 0;
    moveHead(s, id, `commit (amend): ${s.commits[id]?.msg}`);
    return { state: s, output: `[${headBranch(s) ?? 'detached HEAD'} ${id}] ${s.commits[id]?.msg}\n(the old commit ${head} is replaced; it is still in the reflog)`, risk: 'rewrites_history' };
  }
  if (s.staged === 0) return fail(s, s.working ? 'nothing added to commit but untracked/changed files present (use "git add .")' : 'nothing to commit, working tree clean (try "edit" first)');
  const id = addCommit(s, msg || 'update', head ? [head] : []);
  s.staged = 0;
  moveHead(s, id, `commit: ${s.commits[id]?.msg}`);
  return { state: s, output: `[${headBranch(s) ?? 'detached HEAD'} ${id}] ${s.commits[id]?.msg}`, risk: 'safe' };
}

/** Replay the commits of `from` that `onto` lacks on top of `onto` (new ids, old ones stay in the reflog). */
function replay(s: SimState, onto: string, from: string, label: string): string[] {
  const have = ancestors(s, onto);
  const mine = s.order.filter((c) => ancestors(s, from).has(c) && !have.has(c) && (s.commits[c]?.parents.length ?? 0) <= 1);
  let tip = onto;
  const made: string[] = [];
  for (const c of mine) {
    tip = addCommit(s, s.commits[c]?.msg ?? c, [tip]);
    made.push(tip);
  }
  moveHead(s, tip, label);
  return made;
}

function merge(s: SimState, ref: string, { label = `merge ${ref}`, ffOnly = false }: { label?: string; ffOnly?: boolean } = {}): RunResult {
  const head = headId(s);
  const other = resolve(s, ref);
  if (!head || !other) return fail(s, `merge: ${ref} - not something we can merge`);
  if (isAncestor(s, other, head)) return { state: s, output: 'Already up to date.', risk: 'safe' };
  if (isAncestor(s, head, other)) {
    moveHead(s, other, `${label}: Fast-forward`);
    return { state: s, output: `Updating ${head}..${other}\nFast-forward`, risk: 'safe' };
  }
  if (ffOnly) return fail(s, 'fatal: Not possible to fast-forward, aborting.\nThe branches have diverged; --ff-only refuses to create a merge commit.');
  const id = addCommit(s, `Merge ${ref} into ${headBranch(s) ?? 'HEAD'}`, [head, other]);
  moveHead(s, id, `${label}: Merge made by the 'ort' strategy.`);
  return { state: s, output: `Merge made by the 'ort' strategy. (new merge commit ${id})`, risk: 'safe' };
}

/** Git refuses to start a rebase over uncommitted changes, even when the branch is already up to date. */
function uncommittedChanges(s: SimState, action: string): RunResult | null {
  if (!s.working && !s.staged) return null;
  const reason = s.working
    ? `You have unstaged changes.${s.staged ? '\nerror: additionally, your index contains uncommitted changes.' : ''}`
    : 'Your index contains uncommitted changes.';
  return fail(s, `error: cannot ${action}: ${reason}\nerror: Please commit or stash them.`);
}

function rebase(s: SimState, ref: string): RunResult {
  const head = headId(s);
  const onto = resolve(s, ref);
  if (!head || !onto) return fail(s, `fatal: invalid upstream '${ref}'`);
  const dirty = uncommittedChanges(s, 'rebase');
  if (dirty) return dirty;
  if (isAncestor(s, onto, head)) return { state: s, output: `Current branch ${headBranch(s) ?? 'HEAD'} is up to date.`, risk: 'safe' };
  const made = replay(s, onto, head, `rebase (finish): onto ${ref}`);
  return { state: s, output: `Successfully rebased ${made.length} commit(s) onto ${ref}.\nYour old commits got new ids (${made.join(', ')}); the originals are only in the reflog now.`, risk: 'rewrites_history' };
}

function reset(s: SimState, mode: string, ref: string): RunResult {
  const head = headId(s);
  const to = resolve(s, ref);
  if (!head || !to) return fail(s, `fatal: ambiguous argument '${ref}': unknown revision`);
  const undone = [...ancestors(s, head)].filter((c) => !ancestors(s, to).has(c)).length;
  moveHead(s, to, `reset: moving to ${ref}`);
  if (mode === '--hard') {
    const lost = s.working + s.staged;
    s.working = 0;
    s.staged = 0;
    return { state: s, output: `HEAD is now at ${to} ${s.commits[to]?.msg}${lost ? `\n(${lost} uncommitted change(s) discarded for good)` : ''}${undone ? `\n${undone} commit(s) left behind: find them with git reflog` : ''}`, risk: 'can_lose_work' };
  }
  const risk = undone ? 'rewrites_history' : 'safe';
  if (mode === '--soft') {
    s.staged += undone;
    return { state: s, output: `HEAD is now at ${to}. The undone commits' changes are staged.`, risk };
  }
  const unstaged = s.staged;
  s.working += undone + unstaged;
  s.staged = 0;
  return { state: s, output: `HEAD is now at ${to}.${undone ? " The undone commits' changes are in your working tree." : ''}${unstaged ? ` Unstaged ${unstaged} change(s): your edits are still in the working tree.` : ''}`, risk };
}

function push(s: SimState, args: string[], flags: string[]): RunResult {
  const [destination = 'origin', branch] = args;
  if (destination !== 'origin') return fail(s, 'Practice mode only supports the remote origin.');
  if (args.length > 2 || flags.some(f => !['-f', '--force', '--force-with-lease', '-u', '--set-upstream'].includes(f))) {
    return fail(s, 'Practice mode supports one branch at a time. Try git push origin <branch>.');
  }
  const b = branch ?? headBranch(s);
  if (b === null) return fail(s, 'fatal: You are not currently on a branch.');
  const head = Object.hasOwn(s.branches, b) ? s.branches[b] : undefined;
  if (!head) return fail(s, `error: src refspec ${b} does not match any local branch with commits.`);
  const remote = s.remote[b];
  const force = flags.includes('--force') || flags.includes('-f');
  const lease = flags.includes('--force-with-lease');
  if (!remote || isAncestor(s, remote, head)) {
    s.remote[b] = head;
    s.seen[b] = head;
    return { state: s, output: `To origin\n   ${remote ?? '(new)'}..${head}  ${b} -> ${b}`, risk: 'safe' };
  }
  if (lease && s.seen[b] !== remote) return fail(s, ` ! [rejected] ${b} -> ${b} (stale info)\nSomeone pushed since you last fetched: --force-with-lease protected their work. Run git pull --rebase first.`);
  if (force || lease) {
    const lost = [...ancestors(s, remote)].filter((c) => !ancestors(s, head).has(c));
    s.remote[b] = head;
    s.seen[b] = head;
    return { state: s, output: ` + ${remote}...${head} ${b} -> ${b} (forced update)${lost.length ? `\nThe remote no longer has: ${lost.join(', ')}. Anyone who pulled them now has a different history.` : ''}`, risk: 'rewrites_history' };
  }
  return fail(s, ` ! [rejected] ${b} -> ${b} (non-fast-forward)\nThe remote has commits you don't have. Integrate them first: git pull --rebase (or git pull), then push.`);
}

function createBranch(s: SimState, args: string[], switchTo: boolean): RunResult {
  const [name, start = 'HEAD'] = args;
  if (!name) return fail(s, 'fatal: a branch name is required.');
  if (args.length > 2) return fail(s, 'fatal: too many arguments.');
  if (s.branches[name]) return fail(s, `fatal: a branch named '${name}' already exists.`);
  const id = resolve(s, start);
  if (!id || !Object.hasOwn(s.commits, id)) return fail(s, `fatal: not a valid start point: '${start}'`);

  s.branches[name] = id;
  if (!switchTo) return { state: s, output: `Created branch ${name}.`, risk: 'safe' };
  s.head = { branch: name };
  s.reflog.unshift({ id, action: `checkout: moving to ${name}` });
  return { state: s, output: `Switched to a new branch '${name}'`, risk: 'safe' };
}

function renameBranch(s: SimState, rest: string[]): RunResult {
  const [flag, name] = rest;
  if (flag !== '-m' || rest.length !== 2 || !name || name.startsWith('-')) {
    return fail(s, 'Practice only supports "git branch -m <new-name>" to rename the current branch.');
  }
  const current = headBranch(s);
  if (!current) return fail(s, 'fatal: cannot rename a branch while HEAD is detached.');
  if (s.branches[name]) return fail(s, `fatal: a branch named '${name}' already exists.`);
  const conflict = Object.keys(s.branches).find((b) => b !== current && (name.startsWith(b + '/') || b.startsWith(name + '/')));
  if (conflict) return fail(s, `fatal: '${name}' conflicts with branch '${conflict}'.`);
  if (name === 'HEAD' || !/^[\w./-]+$/.test(name) || name.includes('..') || name.endsWith('.') ||
      name.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock'))) {
    return fail(s, `fatal: '${name}' is not a valid branch name in Practice.`);
  }

  const id = headId(s);
  delete s.branches[current];
  s.head = { branch: name };
  if (id) moveHead(s, id, `Branch: renamed refs/heads/${current} to refs/heads/${name}`);
  return { state: s, output: `Renamed branch '${current}' to '${name}'.`, risk: 'safe' };
}

export function run(prev: SimState, line: string): RunResult {
  const s = clone(prev);
  const t = tokenize(line.trim());
  if (t[0] === 'edit') {
    s.working++;
    return { state: s, output: 'You changed a file. (git add . to stage it)', risk: 'safe' };
  }
  if (t[0] !== 'git' || !t[1]) return fail(s, 'Practice mode understands "edit" and a set of git commands. Type "help".');
  const [cmd, ...rest] = t.slice(1) as [string, ...string[]];
  const args = rest.filter((a) => !a.startsWith('-'));
  const flags = rest.filter((a) => a.startsWith('-'));
  switch (cmd) {
    case 'status':
      return { state: s, output: `On ${headBranch(s) ? `branch ${headBranch(s)}` : `detached HEAD at ${headId(s)}`}\nStaged: ${s.staged} · Not staged: ${s.working}${s.stash.length ? ` · Stashes: ${s.stash.length}` : ''}`, risk: 'safe' };
    case 'log': {
      const seen = ancestors(s, headId(s));
      return { state: s, output: s.order.filter((c) => seen.has(c)).reverse().map((c) => `${c} ${s.commits[c]?.msg}`).join('\n') || '(no commits yet)', risk: 'safe' };
    }
    case 'reflog':
      return { state: s, output: s.reflog.map((e, i) => `${e.id} HEAD@{${i}}: ${e.action}`).join('\n') || '(empty)', risk: 'safe' };
    case 'add':
      s.staged += s.working;
      s.working = 0;
      return { state: s, output: s.staged ? `Staged ${s.staged} change(s).` : 'Nothing to add.', risk: 'safe' };
    case 'restore': {
      if (rest.length !== 2 || rest[0] !== '--staged' || rest[1] !== '.') {
        return fail(s, 'Practice only supports "git restore --staged ." to unstage all changes, not individual paths.');
      }
      const count = s.staged;
      s.working += count;
      s.staged = 0;
      return { state: s, output: count ? `Unstaged ${count} change(s). Your edits are still in the working tree.` : 'Nothing to unstage.', risk: 'safe' };
    }
    case 'commit': {
      const m = rest.indexOf('-m');
      return commit(s, m >= 0 ? rest[m + 1] ?? '' : '', flags.includes('--amend'));
    }
    case 'branch':
      if (flags.some((f) => /^(-[mM]|--move(=|$))/.test(f))) return renameBranch(s, rest);
      if (flags.includes('-d') || flags.includes('-D')) {
        const name = args[0] ?? '';
        if (!s.branches[name]) return fail(s, `error: branch '${name}' not found.`);
        if (name === headBranch(s)) return fail(s, `error: Cannot delete branch '${name}' checked out.`);
        const forced = flags.some((f) => ['-D', '-f', '--force'].includes(f));
        const head = headId(s);
        if (!forced && !(head && isAncestor(s, s.branches[name] as string, head))) return fail(s, `error: the branch '${name}' is not fully merged\nIf you are sure you want to delete it, run 'git branch -D ${name}'.`);
        delete s.branches[name];
        return { state: s, output: `Deleted branch ${name}.`, risk: forced ? 'can_lose_work' : 'safe' };
      }
      if (!args[0]) return { state: s, output: Object.keys(s.branches).map((b) => `${b === headBranch(s) ? '* ' : '  '}${b}`).join('\n'), risk: 'safe' };
      if (flags.length) return fail(s, `error: unknown option '${flags[0]}'`);
      return createBranch(s, args, false);
    case 'switch':
    case 'checkout': {
      const create = flags.includes('-c') || flags.includes('-b');
      if (create) {
        if (flags.length > 1) return fail(s, 'error: expected one branch creation option.');
        return createBranch(s, args, true);
      }
      const detach = flags.includes('--detach') || flags.includes('-d');
      const name = args[0] ?? (detach ? 'HEAD' : '');
      if (!detach && Object.hasOwn(s.branches, name)) {
        s.head = { branch: name };
        s.reflog.unshift({ id: s.branches[name] as string, action: `checkout: moving to ${name}` });
        return { state: s, output: `Switched to branch '${name}'`, risk: 'safe' };
      }
      const id = resolve(s, name);
      if (!id || !Object.hasOwn(s.commits, id)) return fail(s, `error: pathspec '${name}' did not match any branch or commit.`);
      if (cmd === 'switch' && !detach) return fail(s, `fatal: a branch is expected, got commit '${name}' (use git switch --detach ${name} or git checkout ${name})`);
      s.head = { detached: id };
      s.reflog.unshift({ id, action: `checkout: moving to ${name}` });
      return { state: s, output: `You are in 'detached HEAD' state at ${id}. Commits made here belong to no branch: create one with git switch -c <name>.`, risk: 'safe' };
    }
    case 'merge':
      return merge(s, args[0] ?? '', { ffOnly: flags.includes('--ff-only') });
    case 'rebase':
      return rebase(s, args[0] ?? '');
    case 'reset':
      return reset(s, flags.find((f) => ['--hard', '--soft', '--mixed'].includes(f)) ?? '--mixed', args[0] ?? 'HEAD');
    case 'revert': {
      const id = resolve(s, args[0] ?? '');
      if (!id || !headId(s)) return fail(s, `fatal: bad revision '${args[0] ?? ''}'`);
      const r = addCommit(s, `Revert "${s.commits[id]?.msg}"`, [headId(s) as string]);
      moveHead(s, r, `revert: ${id}`);
      return { state: s, output: `[${headBranch(s)} ${r}] Revert "${s.commits[id]?.msg}"\nA new commit undoes ${id}; history is not rewritten, so it is safe on shared branches.`, risk: 'safe' };
    }
    case 'cherry-pick': {
      const id = resolve(s, args[0] ?? '');
      if (!id || !headId(s)) return fail(s, `fatal: bad revision '${args[0] ?? ''}'`);
      const c = addCommit(s, s.commits[id]?.msg ?? id, [headId(s) as string]);
      moveHead(s, c, `cherry-pick: ${s.commits[id]?.msg}`);
      return { state: s, output: `[${headBranch(s)} ${c}] ${s.commits[id]?.msg} (a copy of ${id} with a new id)`, risk: 'safe' };
    }
    case 'stash':
      if (rest.length > 1 || (rest.length === 1 && !['list', 'push', 'pop'].includes(rest[0] ?? ''))) {
        return fail(s, 'Practice mode supports git stash, git stash push, git stash list and git stash pop.');
      }
      if (args[0] === 'list') {
        const output = s.stash.map((entry, i) =>
          `stash@{${i}}: ${entry.staged} staged, ${entry.working} unstaged`).join('\n');
        return { state: s, output: output || 'No stash entries found.', risk: 'safe' };
      }
      if (args[0] === 'pop') {
        const top = s.stash.shift();
        if (!top) return fail(s, 'No stash entries found.');
        s.working += top.working + top.staged;
        return { state: s, output: 'Restored your stashed changes.', risk: 'safe' };
      }
      if (!s.working && !s.staged) return fail(s, 'No local changes to save.');
      s.stash.unshift({ working: s.working, staged: s.staged });
      s.working = 0;
      s.staged = 0;
      return { state: s, output: 'Saved working directory and index state. (git stash pop to bring it back)', risk: 'safe' };
    case 'fetch':
      for (const [b, id] of Object.entries(s.remote)) s.seen[b] = id;
      return { state: s, output: 'Fetched origin.', risk: 'safe' };
    case 'pull': {
      const b = headBranch(s);
      if (!b || !s.remote[b]) return fail(s, 'There is no tracking information for the current branch.');
      const dirty = flags.includes('--rebase') ? uncommittedChanges(s, 'pull with rebase') : null;
      if (dirty) return dirty;
      s.seen[b] = s.remote[b] as string;
      return flags.includes('--rebase') ? rebase(s, `origin/${b}`) : merge(s, `origin/${b}`, { label: 'pull' });
    }
    case 'push':
      return push(s, args, flags);
    default:
      return fail(s, `Practice mode doesn't simulate "git ${cmd}" yet. Type "help" for the list.`);
  }
}
