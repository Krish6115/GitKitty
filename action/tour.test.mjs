import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './tour.mjs';

const repository = { private: false, visibility: 'public', owner: { login: 'alice' }, name: 'example' };
const sha = 'a'.repeat(40);
const url = 'https://kitty-server.vercel.app/tour/alice/example';
const page = `<a href="https://github.com/alice/example/blob/${sha}/README.md">Readme</a>`;
const stream = (meta = {}) => 'event: progress\r\ndata: {}\r\n\r\nevent: result\r\ndata: ' +
  JSON.stringify({ meta: { sha, ...meta }, tour: { steps: [{}] } }) + '\r\n\r\n';

test('requests only owner and name, then checks the published source revision', async () => {
  const calls = [];
  const result = await run(repository, 'true', async (endpoint, options) => {
    calls.push(endpoint);
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), { owner: 'alice', repo: 'example' });
      assert.deepEqual(options.headers, { 'Content-Type': 'application/json' });
      return new Response(stream({ sha: 'b'.repeat(40), basedOn: sha, cached: true }));
    }
    return new Response(page);
  });
  assert.deepEqual(calls, ['https://kitty-server.vercel.app/tour', url]);
  assert.equal(result.url, url);
  assert.ok(result.badge.endsWith(`](${url})`));
});

test('refuses private, internal, missing or malformed repository data before sending anything', async () => {
  for (const input of [undefined, { private: false }, { ...repository, private: true },
    { ...repository, visibility: 'internal' }, { ...repository, name: 'repo\nextra=value' }]) {
    await assert.rejects(run(input, 'true', () => assert.fail('unexpected request')), /repository/);
  }
  await assert.rejects(run(repository, 'yes', () => assert.fail()), /generate-tour/);
});

test('never advertises an incomplete tour or a stale public page', async () => {
  for (const [body, pattern] of [
    ['event: error\ndata: {"code":"busy"}', /could not generate/],
    ['event: ping\ndata: {}', /closed/],
    ['event: result\ndata: {', /Invalid/],
    [stream({ modelFailed: true }), /incomplete/],
    [stream({ described: 0 }), /incomplete/],
    [stream({ sha: 'b'.repeat(40) }), /expected tour/],
  ]) {
    await assert.rejects(run(repository, 'true', async (_, opts) =>
      new Response(opts.method ? body : page)), pattern);
  }
  for (const [status, pattern] of [[404, /No published/], [429, /rate limit/], [503, /503/]]) {
    await assert.rejects(run(repository, 'false', async () => new Response('', { status })), pattern);
  }
});

test('runner entry point writes both outputs and a copyable summary in lookup mode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gitkitty-'));
  try {
    const event = join(dir, 'event.json');
    const output = join(dir, 'output');
    const summary = join(dir, 'summary');
    writeFileSync(event, JSON.stringify({ repository }));
    const mock = `globalThis.fetch = async (url, options) => {
      if (url !== '${url}' || options.method) throw Error('unexpected request');
      return new Response('${page}');
    };`;
    const child = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock),
      fileURLToPath(new URL('./index.mjs', import.meta.url))], {
      encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary, 'INPUT_GENERATE-TOUR': 'false' },
    });
    assert.equal(child.status, 0, child.stderr);
    const lines = readFileSync(output, 'utf8').trim().split('\n');
    assert.equal(lines.length, 2);
    assert.equal(lines[0], 'tour-url=' + url);
    assert.ok(lines[1].startsWith('badge=[!['));
    assert.ok(readFileSync(summary, 'utf8').includes(lines[1].slice(6)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
