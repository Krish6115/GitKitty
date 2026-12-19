// The cat renders on github.com and survives GitHub's in-page navigation.
import { join } from 'node:path';
import { launch, log, OUT_DIR } from './launch.js';

export async function catE2E(): Promise<void> {
  const { ctx, extId } = await launch();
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
  await ctx.close();
}
