// "Play tour" in the side panel, with a fake voice so it runs on machines without one: Kitty reads each step, the
// GitHub tab follows, and pause and speed work. The tour is put in storage, so no model is needed.
import { join } from 'node:path';
import { launch, log, OUT_DIR } from './launch.js';

const FAKE_SPEECH = `
  window.__said = [];
  const voice = { voiceURI: 'fake', name: 'Fake voice', lang: 'en-US', localService: true, default: true };
  const second = { ...voice, voiceURI: 'second', name: 'Second voice', default: false };
  let timer;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => [voice, second], addEventListener() {}, removeEventListener() {},
    cancel: () => clearTimeout(timer),
    speak: (u) => { window.__said.push({ text: u.text, rate: u.rate, voice: u.voice.voiceURI }); timer = setTimeout(() => u.onend(), 1500); },
  } });`;

export async function narrationE2E(): Promise<void> {
  const { ctx, sw, extId } = await launch();
  const sha = '903dcce';
  const steps = ['README.md', 'kitty/package.json'].map((path) => ({ path, title: `Title of ${path}`, what: 'What it does.', why_it_matters: 'Why it matters.' }));
  const meta = { owner: 'Krish6115', repo: 'GitKitty', sha, partial: false, cached: false, provider: 'mock', repaired: false, droppedSteps: [], unreadableFiles: 0 };
  const tour = { summary: 'A summary.', stack: [], steps, how_to_run: 'Run npm start.', how_to_contribute: '', good_first_issue_tips: [] };
  const page = await ctx.newPage();
  await page.goto('https://github.com/Krish6115/GitKitty', { waitUntil: 'domcontentloaded' });
  await sw.evaluate(async (s) => chrome.storage.session.set({ 'kitty:tour': s }), { owner: meta.owner, repo: meta.repo, sha, partial: false, steps, currentIndex: 0, result: { tour, meta } });

  const panel = await ctx.newPage();
  await panel.addInitScript(FAKE_SPEECH);
  await panel.setViewportSize({ width: 420, height: 860 });
  await panel.goto(`chrome-extension://${extId}/src/sidepanel/index.html`);
  const player = panel.locator('[data-kitty="tour-player"]');
  const play = player.getByRole('button', { name: 'Play tour' });
  await play.waitFor({ timeout: 5000 });
  // here the panel is a tab of its own, so the GitHub tab has to be the active one when Play is pressed
  await page.bringToFront();
  await play.evaluate((b: HTMLElement) => b.click());
  await player.getByRole('button', { name: 'Pause' }).evaluate((b: HTMLElement) => b.click());
  await page.waitForURL(`**/blob/${sha}/README.md`, { timeout: 15_000 });
  log('Play opened step 1');
  const count = (): Promise<number> => panel.evaluate('window.__said.length') as Promise<number>;
  const before = await count();
  await page.waitForTimeout(2500);
  if ((await count()) !== before) throw new Error('it kept talking while paused');
  await player.getByLabel('Speed').selectOption('1.5');
  await player.getByLabel('Voice').selectOption('second');
  await panel.screenshot({ path: join(OUT_DIR, 'narration.png') });
  await page.bringToFront();
  await player.getByRole('button', { name: 'Play', exact: true }).evaluate((b: HTMLElement) => b.click());
  await player.locator('.now').filter({ hasText: 'What it does.' }).waitFor({ timeout: 5000 });
  const replay = player.getByRole('button', { name: 'Replay step' });
  await replay.evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await player.locator('.now').filter({ hasText: 'Step 1' }).waitFor({ timeout: 5000 });
  const repeats = (await panel.evaluate('window.__said.slice(-2)')) as { text: string; rate: number; voice: string }[];
  if (!repeats.every((s) => s.text.startsWith('Step 1') && s.rate === 1.5 && s.voice === 'second')) {
    throw new Error('replay lost the first sentence, speed or voice');
  }
  await page.waitForURL(`**/blob/${sha}/kitty/package.json`, { timeout: 20_000 });
  log('the GitHub tab followed to step 2');
  await play.waitFor({ timeout: 25_000 }); // the tour is over
  const said = (await panel.evaluate('window.__said')) as { text: string; rate: number }[];
  log(said.map((s) => s.text).join(' | '));
  if (said.filter((s) => s.text.startsWith('Step 2')).length !== 1) throw new Error('step 2 was not announced exactly once');
  if (said.at(-1)?.rate !== 1.5) throw new Error('the chosen speed was not used');
  await ctx.close();
}
