// Learning features: Practice mode (solve a scenario), a guided lesson, the first-PR guide, pasted-error help in the
// chat, and the hover explanation of GitHub's own buttons.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { launch, log, OUT_DIR } from './launch.js';

export async function learnE2E(repo = 'honojs/hono'): Promise<void> {
  const { ctx, sw, extId } = await launch();
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 420, height: 900 });
  await panel.goto(`chrome-extension://${extId}/src/sidepanel/index.html`);

  // 1. Practice: undo a commit and keep the work
  await panel.locator('nav.tabs button', { hasText: 'Learn' }).click();
  await panel.locator('[data-kitty="learn-practice"]').click();
  await panel.locator('[data-kitty="practice"] select').selectOption('undo-commit');
  await panel.locator('[data-kitty="git-graph"] svg').waitFor({ timeout: 5000 });
  await panel.locator('.term-input input').fill('git reset --soft HEAD~1');
  await panel.locator('.term-input button').click();
  await panel.locator('[data-kitty="practice-solved"]').waitFor({ timeout: 5000 });
  await panel.locator('.term-input input').fill('git reset --hard HEAD~1');
  await panel.locator('.term-input button').click();
  const risk = await panel.locator('[data-kitty="practice-log"] .risk').last().innerText();
  log('practice: solved; reset --hard labelled:', risk);
  if (risk !== 'Can lose work') throw new Error('reset --hard not labelled');
  await panel.screenshot({ path: join(OUT_DIR, 'learn-practice.png') });

  // Follow a branch switch, merge and undo without reading the SVG.
  const scenario = panel.locator('[data-kitty="practice"] select');
  await scenario.selectOption('rebase-feature');
  const graph = panel.locator('details.graph-text');
  await graph.locator('summary').press('Enter');
  const text = () => graph.getByRole('list').innerText();
  const command = panel.getByRole('textbox', { name: 'Command' });
  assert.match(await graph.innerText(), /HEAD is on feature at c5/);
  assert.match(await text(), /c1\. Root commit/);
  assert.match(await text(), /c5\. Parent c4/);
  await command.fill('git switch main');
  await command.press('Enter');
  assert.match(await graph.innerText(), /HEAD is on main at c6/);
  const beforeMerge = await text();
  await command.fill('git merge feature');
  await command.press('Enter');
  assert.match(await graph.innerText(), /HEAD is on main at c7/);
  assert.match(await graph.innerText(), /origin\/main at c6/);
  assert.match(await text(), /c7\. Merge parents c6, c5/);
  await panel.locator('[data-kitty="practice-undo"]').press('Space');
  assert.equal(await text(), beforeMerge);
  assert.match(await graph.innerText(), /HEAD is on main at c6/);
  await scenario.selectOption('detached-head');
  assert.match(await graph.innerText(), /HEAD is detached at c4/);
  await command.fill('git switch main');
  await command.press('Enter');
  assert.match(await text(), /c4\. Parent c2\. Unreachable from HEAD or any branch/);

  // 2. a lesson: Repos and status, through to the check
  await panel.locator('[data-kitty="learn-lessons"]').click();
  await panel.locator('[data-kitty="lessons"] .lesson-list button').first().click();
  for (let i = 0; i < 3; i++) await panel.locator('[data-kitty="lesson-next"]').click();
  await panel.locator('[data-kitty="quiz-card"] button.choice', { hasText: /^git status$/ }).click();
  await panel.locator('[data-kitty="lesson-done"]').waitFor({ timeout: 5000 });
  log('lesson: done');
  await panel.screenshot({ path: join(OUT_DIR, 'learn-lesson.png') });

  // 3. first-PR guide
  await panel.locator('[data-kitty="learn-first-pr"]').click();
  const steps = await panel.locator('[data-kitty="first-pr"] .checklist li').count();
  log(`first PR guide: ${steps} steps`);
  if (steps !== 10) throw new Error('first-PR checklist missing');
  await panel.screenshot({ path: join(OUT_DIR, 'learn-first-pr.png') });
  // its steps tick themselves from the GitHub tab's URL, which Chrome only reveals with a github.com host permission
  const gh = await ctx.newPage();
  await gh.goto(`https://github.com/${repo}`, { waitUntil: 'domcontentloaded' });
  const urls = await sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url ?? ''));
  if (!urls.some((u) => u.startsWith(`https://github.com/${repo}`))) throw new Error(`GitHub tab URL not readable: ${JSON.stringify(urls)}`);
  log('first PR guide can read the GitHub tab URL');
  await gh.close();

  // 4. chat: a pasted Git error is recognised instantly
  await panel.locator('nav.tabs button', { hasText: 'Ask Kitty' }).click();
  await panel.locator('.composer textarea').fill("To github.com:me/app.git\n ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to 'github.com:me/app.git'");
  await panel.locator('.composer button[type="submit"]').click();
  await panel.locator('[data-kitty="diagnosis"]').waitFor({ timeout: 15_000 });
  const answer = await panel.locator('.msg.kitty').last().innerText();
  log('diagnosis:', answer.split('\n')[0]);
  if (!answer.includes('git pull --rebase')) throw new Error('no recovery command');
  await panel.screenshot({ path: join(OUT_DIR, 'learn-diagnosis.png') });

  // 5. hover GitHub's Fork button
  const page = await ctx.newPage();
  await page.goto(`https://github.com/${repo}`, { waitUntil: 'domcontentloaded' });
  const fork = page.locator('a, button').filter({ hasText: /^\s*Fork\s*[\d.,]*k?/ }).first();
  log('fork button text:', JSON.stringify((await fork.textContent())?.replace(/\s+/g, ' ').trim()));
  await fork.hover();
  await page.locator('#kitty-root [data-kitty="button-hint"]').waitFor({ timeout: 5000 });
  log('button hint:', (await page.locator('#kitty-root [data-kitty="button-hint"] .meta').innerText()).replace(/\s+/g, ' '));
  await page.screenshot({ path: join(OUT_DIR, 'learn-button-hint.png') });

  // 6. "Show me how": the cat walks through GitHub's own page
  await page.mouse.move(5, 500);
  const kitty = (sel: string) => page.locator(`#kitty-root ${sel}`);
  await kitty('button.cat').click();
  await kitty('[data-kitty="show-me-how"]').click();
  await kitty('[data-guide="explore-repo"]').click();
  await kitty('[data-kitty="guide-step"]').waitFor({ timeout: 5000 });
  await kitty('[data-kitty="highlight"]').waitFor({ timeout: 8000 });
  const first = await kitty('[data-kitty="guide-step"] h3').innerText();
  await kitty('[data-kitty="guide-next"]').click();
  await page.waitForTimeout(1500);
  const second = await kitty('[data-kitty="guide-step"] h3').innerText();
  log(`guide: "${first}" -> "${second}", highlight shown`);
  await page.screenshot({ path: join(OUT_DIR, 'learn-guide.png') });
  await page.locator('#kitty-root [data-kitty="guide-step"] button', { hasText: 'Exit' }).click();

  // 7. Copilot hand-off: a request to write code becomes a prepared Copilot prompt
  await panel.bringToFront();
  await panel.locator('.composer textarea').fill('Write a unit test for the router');
  await panel.locator('.composer button[type="submit"]').click();
  await panel.locator('[data-kitty="copilot-card"]').waitFor({ timeout: 30_000 });
  const opened = ctx.waitForEvent('page');
  await panel.locator('[data-kitty="ask-copilot"]').click();
  const copilot = await opened;
  await copilot.waitForLoadState('domcontentloaded');
  log('copilot tab:', copilot.url());
  // signed out in the test browser: GitHub redirects to its Copilot page and Kitty offers to copy the question
  await copilot.locator('#kitty-root [data-kitty="copilot-note"]').waitFor({ timeout: 15_000 });
  log('copilot note:', (await copilot.locator('#kitty-root [data-kitty="copilot-note"] p').innerText()).slice(0, 90));
  await copilot.screenshot({ path: join(OUT_DIR, 'learn-copilot.png') });
  await ctx.close();
}
