import { appendFileSync, readFileSync } from 'node:fs';
import { run } from './tour.mjs';

try {
  const { repository } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const { url, badge } = await run(repository, process.env['INPUT_GENERATE-TOUR']);
  appendFileSync(process.env.GITHUB_OUTPUT, `tour-url=${url}\nbadge=${badge}\n`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### [Open the GitKitty tour](${url})\n\nCopy this badge into your README once. The link stays the same across runs.\n\n\`\`\`md\n${badge}\n\`\`\`\n`);
  console.log(`Tour available at ${url}`);
} catch (error) {
  console.error(error.name === 'TimeoutError' ? 'GitKitty timed out. Retry the workflow.' : error.message);
  process.exitCode = 1;
}
