import { describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { loadEnv } from '../src/env.js';
import { KittyError } from '../src/llm/errors.js';
import { withFallback } from '../src/llm/fallback.js';
import { withUsageLogging } from '../src/llm/index.js';
import type { Provider } from '../src/llm/types.js';

function appWithTour(meta: Record<string, unknown>) {
  const stored = JSON.stringify({
    tour: { summary: '<script>alert(1)</script> & more', stack: ['Node'], steps: [{ path: 'a b/"x".js', title: '<img src=x>', what: 'w', why_it_matters: 'y' }], how_to_run: 'npm start', how_to_contribute: 'PR', good_first_issue_tips: [] },
    meta: { owner: 'Acme', repo: 'web', sha: 'a'.repeat(40), cached: false, provider: 'groq', repaired: false, droppedSteps: [], usage: null, contextTokens: 1, defaultBranch: 'main', ...meta },
  });
  const storeFetch = (async (_u: string | URL | Request, init?: RequestInit) => {
    const [, key] = JSON.parse(String(init?.body)) as string[];
    return new Response(JSON.stringify({ result: key === 'kitty:tour-latest:acme/web' ? stored : null }));
  }) as typeof fetch;
  return createApp(loadEnv({ KV_REST_API_URL: 'https://redis.example', KV_REST_API_TOKEN: 't' }), { storeFetch });
}

describe('GET /tour/:owner/:repo', () => {
  const app = appWithTour({ partial: false, unreadableFiles: 0 });

  it('shows a complete cached tour with everything escaped and no file warnings', async () => {
    const res = await app.request('/tour/acme/Web');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('/a%20b/%22x%22.js');
    expect(html).not.toContain('file list');
    expect(html).not.toContain('could not read');
  });

  it('explains a truncated file list without implying any reads failed', async () => {
    const res = await appWithTour({ partial: true, unreadableFiles: 0 }).request('/tour/acme/web');
    const html = await res.text();
    expect(html).toContain('GitHub returned only part of the repository’s file list');
    expect(html).not.toContain('could not read');
  });

  it('reports the unreadable count without guessing paths or exposing errors', async () => {
    const res = await appWithTour({
      partial: false, unreadableFiles: 1, droppedSteps: ['ignored.ts'], error: 'upstream error details',
    }).request('/tour/acme/web');
    const html = await res.text();
    expect(html).toContain('Kitty could not read 1 file selected for this tour.');
    expect(html).not.toContain('file list');
    expect(html).not.toContain('ignored.ts');
    expect(html).not.toContain('upstream error details');
  });

  it('shows both notices when the file list is truncated and multiple files are unreadable', async () => {
    const res = await appWithTour({ partial: true, unreadableFiles: 2 }).request('/tour/acme/web');
    const html = await res.text();
    expect(html).toContain('GitHub returned only part of the repository’s file list');
    expect(html).toContain('Kitty could not read 2 files selected for this tour.');
  });

  it('still serves an older cached tour without file availability metadata', async () => {
    const res = await appWithTour({}).request('/tour/acme/web');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/a%20b/%22x%22.js');
    expect(html).not.toContain('file list');
    expect(html).not.toContain('could not read');
  });

  it('offers the install page when there is no tour, and rejects odd names', async () => {
    const res = await app.request('/tour/acme/none');
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('No tour of acme/none yet');
    const odd = await app.request('/tour/acme/%3Cb%3E');
    expect(odd.status).toBe(404);
    expect(await odd.text()).not.toContain('<b>');
  });
});

it('logs the service that really answered', async () => {
  const unused = async (): Promise<never> => { throw new Error('unused'); };
  const groq: Provider = { name: 'groq', chat: unused, async *stream() { throw new KittyError('rate_limited', 'x'); } };
  const backup: Provider = {
    name: 'glm', chat: unused,
    async *stream() { yield { type: 'done', result: { text: 'a', finishReason: 'stop', truncated: false, usage: null, model: 'glm', service: 'glm' } }; },
  };
  const seen: string[] = [];
  await withUsageLogging(withFallback(groq, backup, { until: 0 }), (e) => seen.push(e.provider)).chat({ kind: 'tutor', messages: [] });
  expect(seen).toEqual(['glm']);
});
