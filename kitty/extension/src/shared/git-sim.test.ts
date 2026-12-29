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
