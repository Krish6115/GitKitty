import { describe, expect, it } from 'vitest';
import { emptyState, linear, resolve, type SimState } from './git-sim';
import { PRACTICE_HELP, run, tokenize, type RunResult } from './git-sim-commands';
import { lostCommits, scenarioById, SCENARIOS } from './practice-scenarios';

const play = (s: SimState, ...lines: string[]) => {
  let state = s;
  let last: RunResult = { state, output: '' };
  for (const l of lines) {
    last = run(state, l);
    state = last.state;
  }
  return last;
};

describe('git simulator', () => {
  it('rejects invalid push targets without updating origin or the last seen tips', () => {
    const s = scenarioById('undo-commit')!.setup();
    for (const target of ['origin nonexistent', '--force upstream main', 'origin missing --force-with-lease',
      'origin main extra', 'origin constructor', '--delete origin main']) {
      const result = run(s, 'git push ' + target);
      expect(result.error, target).toBe(true);
      expect(result.state).toEqual(s);
    }
  });

  it('pushes the named local tip even when another branch is checked out', () => {
    const s = play(scenarioById('undo-commit')!.setup(), 'git branch topic HEAD~1').state;
    const pushed = run(s, 'git push origin topic');
    expect(pushed.state.remote).toEqual({ ...s.remote, topic: 'c2' });
    expect(pushed.state.seen).toEqual({ ...s.seen, topic: 'c2' });
    expect(pushed.state.head).toEqual(s.head);
    expect(run(pushed.state, 'git push').state.remote.main).toBe('c3');
  });

  it('lists stashes newest first without saving pending edits or consuming entries', () => {
    const start = play(emptyState(), 'edit').state;
    const empty = run(start, 'git stash list');
    expect(empty.output).toContain('No stash');
    expect(empty.state).toEqual(start);
    const s = play(start, 'git stash', 'edit', 'git add .', 'git stash push', 'edit', 'git add .', 'edit').state;
    const listed = run(s, 'git stash list');
    expect(listed.output.split('\n')).toEqual(['stash@{0}: 1 staged, 0 unstaged', 'stash@{1}: 0 staged, 1 unstaged']);
    expect(listed.state).toEqual(s);
    for (const sub of ['unknown', 'pop stash@{1}', 'list --unknown']) {
      expect(run(s, 'git stash ' + sub)).toMatchObject({ error: true, state: s });
    }
    expect(run(listed.state, 'git stash pop').state.stash).toEqual(s.stash.slice(1));
  });

  it('requires staged work after moving main back in the undo exercise', () => {
    const sc = scenarioById('undo-commit')!;
    const solved = (...commands: string[]) => sc.done(play(sc.setup(), ...commands).state);
    expect(solved('git reset --mixed HEAD~1')).toBe(false);
    expect(solved('git reset --hard HEAD~1', 'edit')).toBe(false);
    expect(solved('edit', 'git add .')).toBe(false);
    expect(solved('git reset --soft HEAD~1')).toBe(true);
    expect(solved('git reset --mixed HEAD~1', 'git add .')).toBe(true);
  });

  it('commits, branches and resolves refs', () => {
    const r = play(emptyState(), 'edit', 'git add .', 'git commit -m "first"', 'edit', 'git add .', 'git commit -m "second"');
    expect(r.state.branches.main).toBe('c2');
    expect(resolve(r.state, 'HEAD~1')).toBe('c1');
    expect(resolve(r.state, 'HEAD^')).toBe('c1');
    expect(resolve(r.state, 'HEAD@{1}')).toBe('c1');
    expect(tokenize('git commit -m "two words"')).toEqual(['git', 'commit', '-m', 'two words']);
  });

  it('unstages all changes without losing later edits or moving HEAD', () => {
    const base = play(emptyState(), 'edit', 'git add .', 'git commit -m "first"', 'git branch topic').state;
    const mixed = play(base, 'edit', 'git add .', 'edit').state;
    const result = run(mixed, 'git restore --staged .');
    expect(result.risk).toBe('safe');
    expect(result.state).toEqual({ ...base, working: 2 });
    expect(run(result.state, 'git status').output).toContain('Staged: 0 · Not staged: 2');
    expect(PRACTICE_HELP).toContain('git restore --staged .');
  });

  it('explains an empty index and rejects unsupported restore arguments without changing state', () => {
    const edited = run(emptyState(), 'edit').state;
    expect(run(edited, 'git restore --staged .')).toMatchObject({ state: edited, risk: 'safe', output: 'Nothing to unstage.' });
    const staged = run(edited, 'git add .').state;
    for (const args of ['.', '--staged', '--staged file.txt', '--staged . other', '--staged --worktree .']) {
      expect(run(staged, `git restore ${args}`)).toMatchObject({
        state: staged, error: true, output: expect.stringContaining('git restore --staged .'),
      });
    }
  });

  it('refuses to commit with nothing staged and explains why', () => {
    expect(play(emptyState(), 'git commit -m x')).toMatchObject({ error: true });
    expect(play(emptyState(), 'edit', 'git commit -m x').output).toContain('git add');
  });

  it('unstages existing edits on a mixed reset, without counting any of them twice', () => {
    const base = play(scenarioById('undo-commit')!.setup(), 'edit', 'edit', 'git add .', 'edit').state;
    expect(base).toMatchObject({ staged: 2, working: 1 });
    for (const command of ['git reset', 'git reset HEAD', 'git reset --mixed']) {
      const result = run(base, command);
      expect(result.state, command).toMatchObject({ staged: 0, working: 3, branches: base.branches });
      expect(result.output, command).toContain('Unstaged 2 change(s)');
      expect(result.output, command).not.toContain('undone');
      expect(run(result.state, command).state, command).toMatchObject({ staged: 0, working: 3 });
    }
    for (const command of ['git reset HEAD~1', 'git reset --mixed HEAD~1']) {
      const result = run(base, command);
      expect(result.state, command).toMatchObject({ staged: 0, working: 4, branches: { main: 'c2' } });
      expect(run(result.state, 'git reset').state, command).toMatchObject({ staged: 0, working: 4 });
    }
    // The undone commit is staged by the soft reset, then unstaged by the mixed one.
    expect(play(base, 'git reset --soft HEAD~1', 'git reset').state).toMatchObject({ staged: 0, working: 4 });
  });

  it('keeps staged edits staged on a soft reset and discards every edit on a hard one', () => {
    const base = play(scenarioById('undo-commit')!.setup(), 'edit', 'edit', 'git add .', 'edit').state;
    expect(run(base, 'git reset --soft').state).toMatchObject({ staged: 2, working: 1 });
    expect(run(base, 'git reset --soft HEAD~1').state).toMatchObject({ staged: 3, working: 1 });
    expect(run(base, 'git reset --hard').state).toMatchObject({ staged: 0, working: 0 });
    expect(run(base, 'git reset --hard HEAD~1').state).toMatchObject({ staged: 0, working: 0 });
  });

  it.each([
    ['unstaged', ['edit'], 'You have unstaged changes.'],
    ['staged', ['edit', 'git add .'], 'Your index contains uncommitted changes.'],
    ['staged and unstaged', ['edit', 'git add .', 'edit'], 'additionally, your index contains uncommitted changes.'],
  ])('refuses to rebase over %s changes and keeps everything as it was', (_kind, edits, message) => {
    const feature = play(scenarioById('rebase-feature')!.setup(), ...edits).state;
    const rebased = run(feature, 'git rebase main');
    expect(rebased).toMatchObject({ error: true });
    expect(rebased.output).toContain('error: cannot rebase:');
    expect(rebased.output).toContain(message);
    expect(rebased.state).toEqual(feature);

    const behind = play(scenarioById('rejected-push')!.setup(), ...edits).state;
    const pulled = run(behind, 'git pull --rebase');
    expect(pulled).toMatchObject({ error: true });
    expect(pulled.output).toContain('error: cannot pull with rebase:');
    expect(pulled.state).toEqual(behind);
  });

  it('refuses a dirty rebase even when the branch is up to date, and works again after a stash', () => {
    const upToDate = play(scenarioById('undo-commit')!.setup(), 'edit').state;
    expect(run(upToDate, 'git rebase HEAD~1')).toMatchObject({ error: true, state: upToDate });

    const feature = play(scenarioById('rebase-feature')!.setup(), 'edit').state;
    const done = play(feature, 'git stash', 'git rebase main', 'git stash pop');
    expect(done.error).toBeFalsy();
    expect(done.state.working).toBe(1);
    expect(scenarioById('rebase-feature')!.done(done.state)).toBe(true);
  });

  it('labels risk: reset --hard loses work, rebase rewrites, revert is safe', () => {
    const base = play(emptyState(), 'edit', 'git add .', 'git commit -m a', 'edit', 'git add .', 'git commit -m b', 'edit').state;
    const hard = run(base, 'git reset --hard HEAD~1');
    expect(hard.risk).toBe('can_lose_work');
    expect(hard.output).toContain('discarded');
    expect(lostCommits(hard.state)).toEqual(['c2']);
    expect(run(base, 'git revert HEAD').risk).toBe('safe');
  });

  it('rejects a non-fast-forward push; --force-with-lease protects unseen work', () => {
    const s = scenarioById('rejected-push')!.setup();
    expect(run(s, 'git push')).toMatchObject({ error: true });
    expect(run(s, 'git push --force-with-lease').output).toContain('stale info');
    expect(run(s, 'git push --force')).toMatchObject({ risk: 'rewrites_history' });
  });

  it('does not simulate unknown commands', () => {
    expect(run(emptyState(), 'git bisect start')).toMatchObject({ error: true });
    expect(run(emptyState(), 'rm -rf /')).toMatchObject({ error: true });
  });
});

describe('branch start points', () => {
  const commands = ['git branch', 'git switch -c', 'git checkout -b'];

  it.each(commands)('%s uses the requested commit and only moves HEAD when switching', (cmd) => {
    const base = linear(['first', 'second', 'third']);
    const result = run(base, `${cmd} old HEAD~1`);
    expect(result.risk).toBe('safe');
    expect(result.state.branches).toEqual({ main: 'c3', old: 'c2' });
    if (cmd === 'git branch') {
      expect(result.state.head).toEqual(base.head);
      expect(result.state.reflog).toEqual(base.reflog);
    } else {
      expect(result.state.head).toEqual({ branch: 'old' });
      expect(result.state.reflog[0]?.id).toBe('c2');
      expect(run(result.state, 'git log').output).toBe('c2 second\nc1 first');
    }
  });

  it.each(commands)('%s leaves the repository alone when the start point is invalid', (cmd) => {
    const base = linear(['first']);
    for (const ref of ['missing-ref', 'HEAD~2', '""', '--missing', 'constructor', 'HEAD c1']) {
      const result = run(base, `${cmd} old ${ref}`);
      expect(result.error).toBe(true);
      expect(result.state).toEqual(base);
    }
  });

  it.each(commands)('%s defaults to HEAD only when it resolves', (cmd) => {
    const base = linear(['first', 'second']);
    expect(run(base, `${cmd} topic`).state.branches.topic).toBe('c2');
    expect(run(emptyState(), `${cmd} topic`)).toMatchObject({ error: true, state: emptyState() });
  });
});

describe('detaching HEAD', () => {
  const start = () => play(scenarioById('undo-commit')!.setup(), 'git branch feature HEAD~1').state;

  it.each(['git switch --detach main', 'git checkout --detach main', 'git switch -d main', 'git checkout -d main',
    'git switch main --detach', 'git switch --detach'])('%s keeps new commits off main', (line) => {
    const s = start();
    const tip = s.branches.main;
    const detached = run(s, line);
    expect(detached.error).toBeFalsy();
    expect(detached.state.head).toEqual({ detached: tip });
    expect(run(detached.state, 'git status').output).toContain(`On detached HEAD at ${tip}`);

    const committed = play(detached.state, 'edit', 'git add .', 'git commit -m "Try something"').state;
    const id = resolve(committed, 'HEAD')!;
    expect(id).not.toBe(tip);
    expect(committed.commits[id]?.parents).toEqual([tip]);
    expect(committed.head).toEqual({ detached: id });
    expect(committed.branches).toEqual(s.branches);

    const back = play(committed, 'git switch main').state;
    expect(back.head).toEqual({ branch: 'main' });
    expect(resolve(back, 'HEAD')).toBe(tip);
  });

  it('detaches at the tip of a branch that is not checked out', () => {
    const s = start();
    expect(run(s, 'git switch --detach feature').state.head).toEqual({ detached: s.branches.feature });
  });

  it.each(['git switch --detach missing', 'git checkout --detach missing', 'git switch --detach constructor',
    'git switch missing', 'git switch constructor'])('%s fails without changing the state', (line) => {
    const s = start();
    const r = run(s, line);
    expect(r.error).toBe(true);
    expect(r.state).toEqual(s);
  });

  it('still switches branches without --detach, and refuses a bare commit', () => {
    const s = start();
    expect(run(s, 'git switch feature').state.head).toEqual({ branch: 'feature' });
    expect(run(s, 'git checkout feature').state.head).toEqual({ branch: 'feature' });
    expect(run(s, `git switch ${s.branches.main}`).output).toContain('a branch is expected');
  });
});

describe('git branch -m', () => {
  it('renames only the current branch and commits on top of its original tip', () => {
    const base = play(linear(['one', 'two']), 'git branch topic HEAD~1', 'edit', 'git add .').state;
    const renamed = run(base, 'git branch -m release/v1');
    expect(renamed.error).toBeFalsy();
    expect(renamed.state.branches).toEqual({ 'release/v1': 'c2', topic: 'c1' });
    expect(renamed.state.head).toEqual({ branch: 'release/v1' });
    expect(renamed.state.remote).toEqual({ main: 'c2' });
    expect(renamed.state.seen).toEqual(base.seen);
    expect(renamed.state.reflog[0]).toEqual({ id: 'c2', action: 'Branch: renamed refs/heads/main to refs/heads/release/v1' });
    expect(PRACTICE_HELP).toContain('git branch -m <new-name>');
    const next = run(renamed.state, 'git commit -m "three"');
    expect(next.state.branches).toEqual({ 'release/v1': 'c3', topic: 'c1' });
    expect(next.state.commits.c3?.parents).toEqual(['c2']);
    expect(next.state.remote).toEqual(base.remote);
  });

  it('renames an unborn branch without inventing a commit', () => {
    const renamed = run(emptyState(), 'git branch -m first');
    expect(renamed.state).toEqual({ ...emptyState(), head: { branch: 'first' } });
    const next = play(renamed.state, 'edit', 'git add .', 'git commit -m "initial"');
    expect(next.state.branches).toEqual({ first: 'c1' });
  });

  it('keeps the original branch when the name cannot be used as a branch ref', () => {
    const s = linear(['one']);
    for (const name of ['HEAD', 'bad..name', 'bad.', 'bad//name', 'bad.lock', '"two words"', 'constructor']) {
      const result = run(s, `git branch -m ${name}`);
      expect(result.error).toBe(true);
      expect(result.state).toEqual(s);
    }
  });

  it.each([['topic', 'topic'], ['topic', 'topic/v1'], ['topic/v1', 'topic']])(
    'leaves both branches alone when %s conflicts with %s', (existing, target) => {
      const base = run(linear(['one', 'two']), `git branch ${existing} HEAD~1`).state;
      const result = run(base, `git branch -m ${target}`);
      expect(result.error).toBe(true);
      expect(result.state).toEqual(base);
    },
  );

  it('refuses a detached HEAD', () => {
    const detached = run(linear(['one']), 'git switch --detach main').state;
    const result = run(detached, 'git branch -m renamed');
    expect(result.error).toBe(true);
    expect(result.output).toContain('detached');
    expect(result.state).toEqual(detached);
  });

  it.each(['-m', '-m ""', '-m main new', '-M new', '--move new', '-m -D topic', 'topic -m new', '-mfoo', '--move=foo'])(
    'rejects unsupported forms without creating or deleting a branch: git branch %s', (args) => {
      const base = run(linear(['one']), 'git branch topic').state;
      const result = run(base, `git branch ${args}`);
      expect(result.error).toBe(true);
      expect(result.state).toEqual(base);
      expect(result.output).toContain('git branch -m');
    },
  );
});

describe('git branch delete', () => {
  const commit = ['edit', 'git add .', 'git commit -m x'];
  const diverged = () => play(emptyState(), ...commit, 'git switch -c feature', ...commit, 'git switch main', ...commit).state;

  it('-d refuses an unmerged branch and leaves the state unchanged', () => {
    const s = diverged();
    const r = run(s, 'git branch -d feature');
    expect(r.error).toBe(true);
    expect(r.output).toBe("error: the branch 'feature' is not fully merged\nIf you are sure you want to delete it, run 'git branch -D feature'.");
    expect(r.state).toEqual(s);
  });

  it('-d refuses from a detached HEAD that cannot reach the tip', () => {
    expect(play(diverged(), 'git checkout c1', 'git branch -d feature')).toMatchObject({ error: true });
  });

  it('-d deletes a merged branch, or one whose tip is HEAD', () => {
    const merged = play(diverged(), 'git merge feature', 'git branch -d feature');
    expect(merged).toMatchObject({ output: 'Deleted branch feature.', risk: 'safe' });
    expect(merged.state.branches.feature).toBeUndefined();
    expect(play(emptyState(), ...commit, 'git branch same', 'git branch -d same').state.branches.same).toBeUndefined();
  });

  it.each(['-D', '-d -f', '-d --force'])('%s deletes an unmerged branch with a warning label', (flags) => {
    const r = run(diverged(), `git branch ${flags} feature`);
    expect(r.risk).toBe('can_lose_work');
    expect(r.state.branches.feature).toBeUndefined();
  });

  it.each(['-d', '-D'])('%s refuses the checked-out branch', (flag) => {
    const s = diverged();
    const r = run(s, `git branch ${flag} main`);
    expect(r).toMatchObject({ error: true, output: "error: Cannot delete branch 'main' checked out." });
    expect(r.state).toEqual(s);
  });
});

describe('practice scenarios can be solved', () => {
  const solutions: Record<string, string[]> = {
    'undo-commit': ['git reset --soft HEAD~1'],
    'recover-reset': ['git reflog', 'git reset --hard c4'],
    'rebase-feature': ['git rebase main'],
    'revert-pushed': ['git revert HEAD', 'git push'],
    'rejected-push': ['git pull --rebase', 'git push'],
    'cherry-pick': ['git switch main', 'git cherry-pick c5'],
    'detached-head': ['git switch -c layout'],
    'stash-before-switch': ['git stash', 'git switch main'],
  };
  for (const sc of SCENARIOS.filter((x) => x.id !== 'sandbox')) {
    it(sc.id, () => {
      const start = sc.setup();
      expect(sc.done(start)).toBe(false);
      const r = play(start, ...(solutions[sc.id] ?? []));
      expect(r.error).toBeFalsy();
      expect(sc.done(r.state)).toBe(true);
    });
  }

  it('a wrong fix does not count: reset --hard on a pushed commit is not a revert', () => {
    const sc = scenarioById('revert-pushed')!;
    expect(sc.done(play(sc.setup(), 'git reset --hard HEAD~1', 'git push --force').state)).toBe(false);
  });
});


describe('stash before switching practice', () => {
  it('starts with staged and unstaged work and can be solved without changing history', () => {
    const sc = scenarioById('stash-before-switch');
    expect(sc).toBeDefined();
    const start = sc!.setup();
    expect(start).toMatchObject({ head: { branch: 'feature' }, staged: 1, working: 1, stash: [] });
    expect(sc!.done(start)).toBe(false);

    const saved = run(start, 'git stash');
    expect(saved.error).toBeFalsy();
    const switched = run(saved.state, 'git switch main');
    expect(switched.error).toBeFalsy();
    expect(switched.state).toMatchObject({
      head: { branch: 'main' }, staged: 0, working: 0,
      stash: [{ staged: 1, working: 1 }],
      commits: start.commits, branches: start.branches, remote: start.remote,
    });
    expect(sc!.done(switched.state)).toBe(true);
    expect(run(switched.state, 'git stash list').output).toBe('stash@{0}: 1 staged, 1 unstaged');
    expect(sc!.setup()).toEqual(start);
  });

  it('does not count moving, discarding, committing, popping or deleting the work as success', () => {
    const sc = scenarioById('stash-before-switch');
    expect(sc).toBeDefined();
    const solved = (...commands: string[]) => sc!.done(play(sc!.setup(), ...commands).state);
    expect(solved('git switch main')).toBe(false);
    expect(solved('git stash')).toBe(false);
    expect(solved('git reset --hard HEAD', 'git switch main')).toBe(false);
    expect(solved('git add .', 'git commit -m "WIP"', 'git switch main')).toBe(false);
    expect(solved('git stash', 'git switch main', 'git stash pop')).toBe(false);
    expect(solved('git stash', 'git switch main', 'git branch -D feature')).toBe(false);
    expect(solved('git restore --staged .', 'git stash', 'git switch main')).toBe(true);
    expect(solved('git add .', 'git stash', 'git switch main')).toBe(true);
  });

  it('keeps both simulated changes recoverable when returning to feature', () => {
    const sc = scenarioById('stash-before-switch');
    expect(sc).toBeDefined();
    const start = sc!.setup();
    const restored = play(start, 'git stash', 'git switch main', 'git switch feature', 'git stash pop');
    expect(restored.error).toBeFalsy();
    expect(restored.state).toMatchObject({
      head: { branch: 'feature' }, working: 2, staged: 0, stash: [],
      commits: start.commits, branches: start.branches,
    });
  });
});
