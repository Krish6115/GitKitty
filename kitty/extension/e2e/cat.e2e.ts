// The cat renders on github.com and survives GitHub's in-page navigation.
import { join } from 'node:path';
import { launch, log, OUT_DIR } from './launch.js';

export async function catE2E(): Promise<void> {
  const { ctx, sw, extId } = await launch();
  const page = await ctx.newPage();
  const check = async (label: string): Promise<void> => {
    await page.waitForSelector('#kitty-root', { state: 'attached', timeout: 15_000 });
    const info = await page.evaluate(() => {
      const root = document.getElementById('kitty-root')?.shadowRoot;
      const sprite = root?.querySelector<HTMLElement>('.cat .sprite');
      const r = sprite?.getBoundingClientRect();
      return {
        drawn: !!sprite && sprite.style.backgroundImage.startsWith('url("data:image/png') && (r?.width ?? 0) >= 64,
        frame: sprite?.dataset.frame,
        mode: root?.querySelector('.kitty')?.getAttribute('data-kitty-mode'),
        w: r?.width, h: r?.height, right: r ? Math.round(innerWidth - r.right) : null, bottom: r ? Math.round(innerHeight - r.bottom) : null,
      };
    });
    if (!info.drawn) throw new Error(`${label}: cat not drawn`);
    log(`${label}:`, JSON.stringify(info));
  };
  await page.goto('https://github.com/git/git', { waitUntil: 'domcontentloaded' });
  await check('repo page');
  await page.screenshot({ path: join(OUT_DIR, 'cat.png') });
  // Escape closes Kitty's menu, but not while typing in a GitHub text field
  const menuVisible = (): Promise<boolean> =>
    page.evaluate(() => Boolean(document.getElementById('kitty-root')?.shadowRoot?.querySelector('.bubble.menu')));
  await page.evaluate(() => document.getElementById('kitty-root')?.shadowRoot?.querySelector<HTMLButtonElement>('.cat')?.click());
  await page.waitForFunction(() => Boolean(document.getElementById('kitty-root')?.shadowRoot?.querySelector('.bubble.menu')), null, { timeout: 2_000 });
  await page.evaluate(() => {
    const ta = document.createElement('textarea');
    ta.id = 'kitty-e2e-ta';
    document.body.append(ta);
    ta.focus();
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  if (!(await menuVisible())) throw new Error('Escape inside textarea should not close Kitty menu');
  await page.evaluate(() => document.getElementById('kitty-e2e-ta')?.remove());
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('kitty-root')?.shadowRoot?.querySelector('.bubble.menu'), null, { timeout: 2_000 });
  log('escape: ignored in textarea, closes menu outside editable fields');
  // theme follows GitHub's setting: OS dark -> dark; GitHub forced light -> light
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(200);
  const themeAuto = await page.evaluate(() => document.getElementById('kitty-root')?.dataset.theme);
  await page.evaluate(() => document.documentElement.setAttribute('data-color-mode', 'light'));
  await page.waitForTimeout(200);
  const themeForced = await page.evaluate(() => document.getElementById('kitty-root')?.dataset.theme);
  if (themeAuto !== 'dark' || themeForced !== 'light') throw new Error(`theme sync: auto+dark OS -> ${themeAuto}, GitHub light -> ${themeForced}`);
  log(`theme: OS dark -> ${themeAuto}; GitHub set to light -> ${themeForced}`);
  // the side panel follows GitHub too, even with a dark OS
  const panel = await ctx.newPage();
  await panel.emulateMedia({ colorScheme: 'dark' });
  await panel.goto(`chrome-extension://${extId}/src/sidepanel/index.html`);
  await panel.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 2_000 });
  await page.evaluate(() => document.documentElement.setAttribute('data-color-mode', 'dark'));
  await panel.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 2_000 });
  log('side panel theme follows GitHub: light -> dark');
  await panel.close();
  await page.click('a[href="/git/git/pulls"]');
  await page.waitForURL('**/pulls');
  await check('after in-page navigation to /pulls');

  // Escape hides an active tour bubble on issue, PR and CI pages; clicking Kitty offers Resume tour and returns to the step
  const sha = (await fetch('https://api.github.com/repos/Krish6115/GitKitty/commits/main', {
    headers: { Accept: 'application/vnd.github.sha' },
  }).then((r) => (r.ok ? r.text() : ''))).trim() || 'main';
  const tourSteps = [
    { path: 'README.md', title: 'Start here', what: 'Overview of the repo.', why_it_matters: 'Shows how it is organized.' },
    { path: 'CONTRIBUTING.md', title: 'Contributing', what: 'How to send a PR.', why_it_matters: 'Explains checks to run.' },
  ];
  await sw.evaluate(([steps, head]) => chrome.storage.session.set({
    'kitty:tour': {
      owner: 'Krish6115',
      repo: 'GitKitty',
      sha: head,
      partial: false,
      steps,
      currentIndex: 0,
      result: {
        tour: { summary: 'Test tour', stack: ['TypeScript'], steps, how_to_run: '', how_to_contribute: '', good_first_issue_tips: [] },
        meta: { owner: 'Krish6115', repo: 'GitKitty', sha: head, partial: false, cached: true, provider: 'mock', repaired: false, droppedSteps: [], unreadableFiles: 0, defaultBranch: 'main' },
      },
    },
  }), [tourSteps, sha] as const);

  const pages: { label: string; url: string; expectedIds: string[] }[] = [
    { label: 'issue', url: 'https://github.com/Krish6115/GitKitty/issues/43', expectedIds: ['resume-tour', 'fix-this-issue', 'start-tour', 'ask'] },
    { label: 'pr', url: 'https://github.com/Krish6115/GitKitty/pull/42', expectedIds: ['resume-tour', 'preflight', 'pr-tour', 'ask'] },
    { label: 'ci', url: 'https://github.com/Krish6115/GitKitty/actions/runs/50495615969', expectedIds: ['resume-tour', 'ci-explain', 'show-me-how', 'ask'] },
  ];
  for (const p of pages) {
    await page.goto(p.url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(document.getElementById('kitty-root')?.shadowRoot?.querySelector('[data-kitty="resume"]')), null, { timeout: 10_000 });
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    // Clicking the cat while a tour bubble is visible must not open a stale menu behind it
    await page.evaluate(() => document.getElementById('kitty-root')?.shadowRoot?.querySelector<HTMLButtonElement>('.cat')?.click());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('kitty-root')?.shadowRoot?.querySelector('[data-kitty="resume"]'), null, { timeout: 2_000 });
    if (await menuVisible()) throw new Error(`${p.label}: Escape revealed a stale menu after clicking the cat during a tour bubble`);
    await page.evaluate(() => document.getElementById('kitty-root')?.shadowRoot?.querySelector<HTMLButtonElement>('.cat')?.click());
    await page.waitForFunction(() => Boolean(document.getElementById('kitty-root')?.shadowRoot?.querySelector('.bubble.menu')), null, { timeout: 2_000 });
    const ids = await page.evaluate(() =>
      [...(document.getElementById('kitty-root')?.shadowRoot?.querySelectorAll<HTMLButtonElement>('.bubble.menu button') ?? [])].map((b) => b.dataset.kitty ?? ''),
    );
    if (ids.length > 4 || JSON.stringify(ids) !== JSON.stringify(p.expectedIds)) {
      throw new Error(`${p.label} menu after Escape: got ${JSON.stringify(ids)}, expected ${JSON.stringify(p.expectedIds)}`);
    }
    await page.screenshot({ path: join(OUT_DIR, `escape-resume-${p.label}.png`) });
    log(`escape -> resume menu (${p.label}):`, JSON.stringify(ids));
  }
  await page.evaluate(() => document.getElementById('kitty-root')?.shadowRoot?.querySelector<HTMLButtonElement>('[data-kitty="resume-tour"]')?.click());
  await page.waitForURL(`**/Krish6115/GitKitty/blob/${sha}/README.md`, { timeout: 15_000 });
  await page.waitForFunction(() => Boolean(document.getElementById('kitty-root')?.shadowRoot?.querySelector('[data-kitty="step"]')), null, { timeout: 10_000 });
  await page.screenshot({ path: join(OUT_DIR, 'escape-resume-step.png') });
  log('escape -> resume clicked: returned to step 1 (README.md)');

  // Saved-tour path after session storage clear also shows Resume tour on issue pages
  await sw.evaluate(() => chrome.storage.session.clear());
  await page.goto('https://github.com/Krish6115/GitKitty/issues/43', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#kitty-root', { state: 'attached', timeout: 15_000 });
  await page.evaluate(() => document.getElementById('kitty-root')?.shadowRoot?.querySelector<HTMLButtonElement>('.cat')?.click());
  await page.waitForFunction(() => Boolean(document.getElementById('kitty-root')?.shadowRoot?.querySelector('[data-kitty="resume-tour"]')), null, { timeout: 10_000 });
  log('saved tour after session clear (issue): Resume tour offered');
  await sw.evaluate(() => chrome.storage.local.remove('kitty:saved-tours'));

  await ctx.close();
}
