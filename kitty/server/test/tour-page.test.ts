import { describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { loadEnv } from '../src/env.js';
import { KittyError } from '../src/llm/errors.js';
import { withFallback } from '../src/llm/fallback.js';
import { withUsageLogging } from '../src/llm/index.js';
import type { Provider } from '../src/llm/types.js';

function appWithTour(meta: Record<string, unknown>, paths = ['a b/"x".js']) {
  const steps = paths.map((path) => ({ path, title: '<img src=x>', what: 'w', why_it_matters: 'y' }));
  const stored = JSON.stringify({
    tour: { summary: '<script>alert(1)</script> & more', stack: ['Node'], steps, how_to_run: 'npm start', how_to_contribute: 'PR', good_first_issue_tips: [] },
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

  it('keeps links to the same filename in different folders stable across reordering and revisions', async () => {
    const paths = ['src/index.ts', '日本語/a & "<b>"#%/index.ts'];
    async function links(files: string[], sha: string) {
      const html = await (await appWithTour({ sha }, files).request('/tour/acme/web')).text();
      expect(html).toContain('Link to 日本語/a &amp; &quot;&lt;b&gt;&quot;#%/index.ts');
      expect(html).not.toContain('<b>');
      return Array.from(html.matchAll(/<li id="([^"]+)"[^>]*>(.*?)<\/li>/gs), ([, id, step]) => {
        expect(step).toContain(`href="#${id}"`);
        return id;
      });
    }
    const ids = await links(paths, 'a'.repeat(40));
    expect(new Set(ids).size).toBe(2);
    expect(await links([...paths].reverse(), 'b'.repeat(40))).toEqual([...ids].reverse());
    expect(new Set(await links([...paths, ...paths], 'bad-sha')).size).toBe(4);
  });

  it('indexes each step using its existing fragment and escaped full file path', async () => {
    const paths = ['src/index.ts', '日本語/a & "<b>"#%/index.ts', 'src/index.ts', 'long/'.repeat(20) + 'file.ts'];
    const html = await (await appWithTour({}, paths).request('/tour/acme/web')).text();
    const index = html.match(/<details class="tour-file-index">([\s\S]*?)<\/details>/)?.[1];
    expect(index).toBeDefined();
    expect(index).toContain('<summary>Files in this tour (4)</summary>');
    expect(index).toContain('<nav aria-label="Tour file index">');
    const indexIds = Array.from(index!.matchAll(/<a href="#([^"]+)">/g), ([, id]) => id);
    const stepIds = Array.from(html.matchAll(/<li id="([^"]+)"/g), ([, id]) => id);
    expect(indexIds).toEqual(stepIds);
    expect(new Set(indexIds).size).toBe(paths.length);
    expect(index).toContain('src/index.ts');
    expect(index).toContain('日本語/a &amp; &quot;&lt;b&gt;&quot;#%/index.ts');
    expect(index).toContain(paths[3]);
    expect(index).not.toContain('<b>');
    expect(html).not.toContain('<script');
  });

  it('omits the file index from a single-step tour', async () => {
    const html = await (await appWithTour({}, ['src/index.ts']).request('/tour/acme/web')).text();
    expect(html).not.toContain('<details class="tour-file-index">');
  });

  it('links the exact snapshot while keeping the latest-repository button distinct', async () => {
    const res = await appWithTour({ partial: false, unreadableFiles: 0 }).request('/tour/acme/web');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`href="https://github.com/Acme/web/tree/${'a'.repeat(40)}"`);
    expect(html).toContain('commit aaaaaaa (browse this snapshot)');
    expect(html).toContain('href="https://github.com/Acme/web">View on GitHub</a>');
    expect(html).toContain(`/blob/${'a'.repeat(40)}/a%20b/%22x%22.js`);
    expect(html).not.toContain('<script>');
  });

  it('uses the older revision of a reused cached tour for both snapshot and file links', async () => {
    const res = await appWithTour({ partial: false, unreadableFiles: 0, sha: 'b'.repeat(40), basedOn: 'a'.repeat(40) }).request('/tour/acme/web');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`href="https://github.com/Acme/web/tree/${'a'.repeat(40)}"`);
    expect(html).toContain(`/blob/${'a'.repeat(40)}/a%20b/%22x%22.js`);
    expect(html).toContain('commit aaaaaaa (browse this snapshot)');
    expect(html).not.toContain(`tree/${'b'.repeat(40)}`);
    expect(html).not.toContain(`blob/${'b'.repeat(40)}`);
  });

  it('falls back to the tour SHA when a cached tour has an invalid older revision', async () => {
    const res = await appWithTour({ partial: false, unreadableFiles: 0, sha: 'b'.repeat(40), basedOn: 'not-a-sha' }).request('/tour/acme/web');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`href="https://github.com/Acme/web/tree/${'b'.repeat(40)}"`);
    expect(html).toContain(`/blob/${'b'.repeat(40)}/a%20b/%22x%22.js`);
  });

  it('avoids broken snapshot and file links for invalid stored SHA metadata', async () => {
    const res = await appWithTour({ partial: false, unreadableFiles: 0, sha: 'bad"><script>alert(1)</script>' }).request('/tour/acme/web');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('/tree/');
    expect(html).not.toContain('/blob/bad');
    expect(html).toContain('bad&quot;&gt;&lt;s');
    expect(html).toContain('href="https://github.com/Acme/web">View on GitHub</a>');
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
