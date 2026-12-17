import { describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { loadEnv } from '../src/env.js';

describe('public pages', () => {
  const app = createApp(loadEnv({}));

  it('serves the landing page with a link to the privacy policy', async () => {
    const res = await app.request('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="https://github.com/Krish6115/GitKitty/blob/main/docs/sample-tour.md"');
  });

  it('serves the privacy policy', async () => {
    const res = await app.request('/privacy');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<title>GitKitty privacy policy</title>');
    expect(html).toContain('Limited Use');
  });
});
