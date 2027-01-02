import type { TourResult } from '../tour/schema.js';
import { htmlPage } from './page-style.js';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Tours are written by a model from repository content, so every value is escaped. */
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

const INSTALL = '<a class="btn" href="/">Get Kitty for your browser</a>';
const paragraph = (text: string): string => `<p style="white-space:pre-wrap">${esc(text)}</p>`;
/** Cached metadata is outside input: only a full GitHub SHA can make a tree/blob link that resolves. */
const validRevision = (value: string | undefined): string | undefined =>
  typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value) ? value : undefined;

export function tourPage({ tour, meta }: TourResult): string {
  const name = `${meta.owner}/${meta.repo}`;
  const { unreadableFiles } = meta;
  const repoUrl = `https://github.com/${encodeURIComponent(meta.owner)}/${encodeURIComponent(meta.repo)}`;
  // A reused cached tour explains basedOn (the older commit), not the newer sha it was served for.
  const revision = validRevision(meta.basedOn) ?? validRevision(meta.sha);
  const snapshotUrl = revision ? esc(`${repoUrl}/tree/${encodeURIComponent(revision)}`) : undefined;
  const shortSha = typeof meta.sha === 'string' ? meta.sha.slice(0, 7) : '';
  const commitLink = snapshotUrl && revision
    ? `<a href="${snapshotUrl}">commit ${esc(revision.slice(0, 7))} (browse this snapshot)</a>`
    : `commit ${esc(shortSha)}`;
  const fileUrl = (path: string): string => esc(`${repoUrl}/blob/${encodeURIComponent(revision ?? '')}/${path.split('/').map(encodeURIComponent).join('/')}`);
  const occurrences = new Map<string, number>();
  const indexedSteps = tour.steps.map((s) => {
    // A file keeps its link across revisions and reordering. A cached tour can visit it twice.
    const count = (occurrences.get(s.path) ?? 0) + 1;
    occurrences.set(s.path, count);
    const id = `step-${Buffer.from(s.path).toString('base64url')}${count > 1 ? `.${count}` : ''}`;
    return { ...s, id };
  });
  const fileIndex = indexedSteps.length > 1
    ? `<details class="tour-file-index"><summary>Files in this tour (${indexedSteps.length})</summary><nav aria-label="Tour file index"><ol>${indexedSteps.map(({ id, path }) => `<li><a href="#${id}">${esc(path)}</a></li>`).join('')}</ol></nav></details>`
    : '';
  const steps = indexedSteps.map((s) => {
    const { id } = s;
    const title = revision ? `<a href="${fileUrl(s.path)}">${esc(s.title)}</a>` : esc(s.title);
    const link = `<a class="step-link" href="#${id}" aria-label="Link to ${esc(s.path)}">#</a>`;
    return `<li id="${id}" tabindex="-1"><h3>${title} ${link}</h3><code>${esc(s.path)}</code>${paragraph(s.what)}<p><strong>Why it matters:</strong> ${esc(s.why_it_matters)}</p></li>`;
  }).join('\n');
  return htmlPage(
    esc(`Tour of ${name} | GitKitty`),
    esc(tour.summary.replace(/\s+/g, ' ').slice(0, 160)),
    `  <h1>${esc(name)}</h1>
  <p class="lead">${esc(tour.summary)}</p>
  ${tour.stack.length ? `<p class="meta">${esc(tour.stack.join(' · '))}</p>` : ''}
  ${INSTALL}
  <a class="btn ghost" href="${esc(repoUrl)}">View on GitHub</a>
  <h2>The tour</h2>
  ${meta.partial ? paragraph('GitHub returned only part of the repository’s file list, so Kitty could not consider every file for this tour.') : ''}
  ${unreadableFiles > 0 ? paragraph(`Kitty could not read ${unreadableFiles} ${unreadableFiles === 1 ? 'file' : 'files'} selected for this tour.`) : ''}
  ${fileIndex}
  <ol class="steps">${steps}</ol>
  <h2>How to run it</h2>${paragraph(tour.how_to_run)}
  <h2>How to contribute</h2>${paragraph(tour.how_to_contribute)}
  <footer>Written by a language model from ${commitLink}; check the code before relying on it. <a href="/privacy">Privacy policy</a></footer>`,
  );
}

export function noTourPage(owner: string, repo: string): string {
  const name = esc(`${owner}/${repo}`);
  return htmlPage(
    `No tour of ${name} yet | GitKitty`,
    'This repository has not been toured yet.',
    `  <h1>No tour of ${name} yet</h1>
  <p class="lead">Open the repository with Kitty installed and choose "Tour this repo". The finished tour of a public repository appears here.</p>
  ${INSTALL}`,
  );
}
