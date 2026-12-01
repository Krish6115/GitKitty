// POST /tour: streamed progress events (SSE) followed by a result or error event.
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Env } from '../env.js';
import { createGitHubClient } from '../github/client.js';
import type { RateLimiter } from '../lib/rate-limit.js';
import { tourCacheFromEnv } from '../lib/tour-store.js';
import { TourRequestSchema, type TourStep } from '../tour/schema.js';
import type { TourStage, TourStart } from '../tour/service.js';
import { getTour } from '../tour/service.js';
import { getPrTour } from '../tour/pr-service.js';
import { noTourPage, tourPage } from './tour-page.js';
import { guard, sendEvent, withPings, type RouteDeps } from './common.js';

export function tourRoute(env: Env, limiter: RateLimiter, deps: RouteDeps = {}): Hono {
  const route = new Hono();
  const cache = tourCacheFromEnv(env, deps.storeFetch);

  // a finished public-repo tour as a web page; it only reads the cache, so it costs no tokens
  route.get('/tour/:owner/:repo', async (c) => {
    const { owner, repo } = c.req.param();
    const name = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
    if (!name.test(owner) || !name.test(repo)) return c.notFound();
    const found = await cache.latest?.(`${owner}/${repo}`.toLowerCase());
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    return found ? c.html(tourPage(found)) : c.html(noTourPage(owner, repo), 404);
  });

  route.post('/tour', async (c) => {
    const body = TourRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ code: 'bad_request', message: 'Expected {"owner": string, "repo": string}.' }, 400);
    const g = guard(c, env, limiter, deps);
    if (g instanceof Response) return g;
    const githubToken = c.req.header('x-kitty-github-token')?.trim() || env.GITHUB_TOKEN;
    const github = createGitHubClient({ token: githubToken, ...(deps.githubFetch ? { fetchImpl: deps.githubFetch } : {}) });

    return streamSSE(c, (stream) =>
      withPings(stream, deps.keepAliveMs ?? 10_000, async () => {
        const req = {
          owner: body.data.owner,
          repo: body.data.repo,
          issue: body.data.issue,
          signal: c.req.raw.signal,
          onProgress: (stage: TourStage, message: string) => void sendEvent(stream, 'progress', { stage, message }),
          onStart: (start: TourStart) => void sendEvent(stream, 'start', start),
          onStep: (step: TourStep, index: number) => void sendEvent(stream, 'step', { index, step }),
        };
        const pr = body.data.pr;
        const result = pr
          ? await getPrTour({ github, provider: g.provider, cache }, { ...req, pr })
          : await getTour({ github, provider: g.provider, cache, maxSteps: env.TOUR_MAX_STEPS }, req);
        await sendEvent(stream, 'result', result);
      }),
    );
  });
  return route;
}
