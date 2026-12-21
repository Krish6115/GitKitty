const server = 'https://kitty-server.vercel.app';

function checkResponse(response) {
  if (response.status === 429) throw new Error('GitKitty rate limit reached. Retry later.');
  if (!response.ok) throw new Error(`GitKitty returned HTTP ${response.status}.`);
}

// Progress and heartbeat events can precede a terminal error, even on HTTP 200.
function readResult(body) {
  for (const block of body.split(/\r?\n\r?\n/)) {
    const event = /^event: *(\w+)/m.exec(block)?.[1];
    if (event === 'error') throw new Error('GitKitty could not generate the tour. Retry later.');
    if (event !== 'result') continue;
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5)).join('\n');
    try {
      return JSON.parse(data);
    } catch {
      throw new Error('Invalid tour result from GitKitty.');
    }
  }
  throw new Error('GitKitty closed the stream before returning a tour.');
}

export async function run(repository, generate = 'true', request = fetch) {
  if (repository?.private !== false || repository.visibility !== 'public') {
    throw new Error('GitKitty requires a public repository in the workflow event.');
  }
  const { name: repo, owner: { login: owner } } = repository;
  if (![owner, repo].every(s => typeof s === 'string' && /^(?!\.{1,2}$)[\w.-]{1,100}$/.test(s))) {
    throw new Error('Invalid GitHub repository name.');
  }
  if (!['true', 'false'].includes(generate)) throw new Error('generate-tour must be true or false.');
  const url = `${server}/tour/${owner}/${repo}`;
  const options = { signal: AbortSignal.timeout(300_000), redirect: 'error' };
  let revision;
  if (generate === 'true') {
    const response = await request(`${server}/tour`, {
      ...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, repo }),
    });
    checkResponse(response);
    const { meta, tour } = readResult(await response.text()) ?? {};
    if (!Array.isArray(tour?.steps) || !tour.steps.length || !meta || meta.modelFailed ||
        (meta.described !== undefined && meta.described !== tour.steps.length)) {
      throw new Error('GitKitty returned an incomplete tour. Retry later.');
    }
    // A cached tour can refer to an earlier commit whose files still match.
    revision = meta.basedOn ?? meta.sha;
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Missing tour commit.');
  }

  const page = await request(url, options);
  if (page.status === 404) throw new Error('No published tour found. Run again with generate-tour enabled.');
  checkResponse(page);
  const html = await page.text();
  const prefix = `https://github.com/${owner}/${repo}/blob/`.toLowerCase();
  const commits = new Set();
  for (const [, href] of html.matchAll(/<a\s+[^>]*?\bhref="([^"]+)"/gi)) {
    if (!href.toLowerCase().startsWith(prefix)) continue;
    const match = /^([a-f0-9]{40})\/.+/.exec(href.slice(prefix.length));
    if (match) commits.add(match[1]);
  }
  const [sha] = commits;
  if (commits.size !== 1 || (revision && sha !== revision)) {
    throw new Error('The public page does not contain the expected tour. Retry later.');
  }
  return { url, sha, badge: `[![Tour this repo with GitKitty](https://img.shields.io/badge/tour%20this%20repo-GitKitty-1f883d)](${url})` };
}
