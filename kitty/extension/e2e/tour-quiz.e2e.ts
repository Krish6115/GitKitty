// "Check what you learned" under a finished tour: three questions, the score, and a link back to a missed step.
// The tour is put in storage, so no model is needed.
import { join } from 'node:path';
import { launch, log, OUT_DIR } from './launch.js';

export async function tourQuizE2E(): Promise<void> {
  const { ctx, sw, extId } = await launch({ width: 420, height: 900 });
  const sha = 'e0d7508';
  const steps = [
    ['README.md', 'Explains what GitKitty is and how to install it.'],
    ['kitty/package.json', 'Lists the workspaces and the scripts that build and test everything.'],
    ['kitty/server/src/app.ts', 'Creates the Hono app and mounts every route.'],
    ['kitty/extension/src/content/index.tsx', 'Mounts the cat on GitHub pages inside a shadow root.'],
  ].map(([path, what]) => ({ path: path as string, title: `Look at ${path}`, what: what as string, why_it_matters: 'It matters.' }));
  const meta = { owner: 'Krish6115', repo: 'GitKitty', sha, partial: false, cached: false, provider: 'mock', repaired: false, droppedSteps: [], unreadableFiles: 0 };
  const tour = { summary: 'A summary.', stack: [], steps, how_to_run: 'npm start', how_to_contribute: '', good_first_issue_tips: [] };
  await sw.evaluate(async (s) => chrome.storage.session.set({ 'kitty:tour': s }), { owner: meta.owner, repo: meta.repo, sha, partial: false, steps, currentIndex: 0, result: { tour, meta } });

  const panel = await ctx.newPage();
  await panel.goto(`chrome-extension://${extId}/src/sidepanel/index.html`);
  await panel.locator('[data-kitty="tour-panel"] > summary').click();
  const quiz = panel.locator('[data-kitty="tour-quiz"]');
  await quiz.locator('summary').click();
  const qs = quiz.locator('.quiz-q');
  if ((await qs.count()) !== 3) throw new Error(`expected 3 questions, got ${await qs.count()}`);
  // answer the first one wrong and the rest right, using the clue to find the right file
  for (let i = 0; i < 3; i++) {
    const q = qs.nth(i);
    const clue = await q.locator('p').innerText();
    const right = steps.find((s) => clue.includes(s.what.split(' ').slice(1, 4).join(' ')))?.path ?? '';
    const choices = await q.locator('button.choice').allInnerTexts();
    if (choices.length !== 4 || !choices.includes(right)) throw new Error(`question ${i + 1} choices: ${choices.join(', ')}`);
    await q.locator('button.choice', { hasText: i === 0 ? choices.find((c) => c !== right) : right }).first().click();
  }
  const result = await quiz.locator('[data-kitty="tour-quiz-result"]').innerText();
  log('result:', result.replace(/\s+/g, ' '));
  if (!/2 of 3 right/.test(result) || !/Step \d/.test(result)) throw new Error(`unexpected result: ${result}`);
  await panel.screenshot({ path: join(OUT_DIR, 'tour-quiz.png'), fullPage: true });
  await quiz.getByRole('button', { name: 'New questions' }).click();
  if ((await quiz.locator('button.choice.right').count()) !== 0) throw new Error('new questions kept the old answers');
  await ctx.close();
}
