# Kitty

Kitty is a Chrome extension (Manifest V3) plus a small Hono server. The extension adds a pixel cat to github.com; the server fetches context from GitHub, retrieves matching learning material, and calls a language model: Qwen 3.8 on Groq first (fast, small free limits), `glm-5.3-flash` when Groq is at its limit.

## Features

| Feature | Where | Model calls |
|---|---|---|
| Repo tour | Cat menu on a repo page. Picks 5–12 files (README, build files, entry point, core modules, tests, CI) and explains each one. | Yes |
| Issue walkthrough | Cat menu on an issue page. Files likely involved, plus git commands for your fork and branch. | Yes |
| PR tour | Cat menu on a PR. Walks through the changed files and their diffs. | Yes |
| Ask Kitty | Side panel chat. Cited answers; can read the open page and the repo's files; adapts to your level. | Yes, except saved answers and recognised Git errors |
| Explain this | Select text on GitHub, or right-click. Commands get a risk label. | Yes |
| Why did this fail? | Cat menu on a failed Actions run. | Yes, unless only an exit code is available |
| Good first issues | Cat menu on a repo, or "find me an issue about X" in the chat. | No |
| Check my PR | Cat menu on a PR: conflicts, description, linked issue, tests, commit hygiene, secrets and debug code in the diff. Optional drafted description. | Only for the draft |
| Learn tab | Lessons, spaced-review quizzes, a Git simulator for practice, and a first-PR checklist. | No |
| Show me how | Cat menu. Step-by-step pointers to GitHub's own buttons and tabs. | No |
| Button hints | Hover buttons like *Sync fork* or *Squash and merge*. | No |
| Copilot hand-off | Requests to write code are typed into GitHub Copilot's chat for you to review and send. | No |

## Install

1. Download the [Chrome extension ZIP](https://github.com/Krish6115/GitKitty/releases/download/v0.10.0/kitty-extension-v0.10.0.zip) and unzip it.
2. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick the folder.
3. Open a repository on github.com and click the cat.

You can also press `Alt+K` (`MacCtrl+K` on macOS) to open Kitty's chat anytime. You can customize the shortcut at `chrome://extensions/shortcuts`.

Release builds use the hosted server at `https://kitty-server.vercel.app` (20 requests per minute per IP). You can add your own model API key in Settings.

## Read a practice merge with the keyboard

1. In **Learn**, open **Practice** and choose **Rebase your branch on the latest main**. This exercise starts with two diverging branches. Try a merge first to see how it differs from a rebase.
2. Tab to **Commit graph as text** and press Enter. HEAD starts on `feature` at `c5`. Both `main` and `origin/main` point to `c6`.
3. Tab to **Command**, type `git switch main` and press Enter. Press Shift+Tab until you reach **Commit graph as text** again. Check that HEAD moved to `c6`.
4. In **Command**, run `git merge feature`. The first entry now shows `c7` with parents `c6` and `c5`. Only local `main` moved to `c7`.
5. Tab to **Undo last command** and press Space. The merge disappears and HEAD returns to `main` at `c6`. Choose **Start over** to try the rebase.

## How it works

```mermaid
flowchart LR
  subgraph EXT["Chrome extension on github.com"]
    direction TB
    CS["<b>On the page</b> (content script)<br/>Kitty the cat · repo / issue / PR tours<br/>Show me how · Explain this · button hints<br/>PR check · Copilot hand-off"]
    SP["<b>Side panel</b><br/>Ask Kitty chat · Learn: lessons, quizzes<br/>Practice (Git simulator) · First PR guide"]
    LOCAL[("Browser storage<br/>settings · progress · tour state<br/>(never leaves the browser)")]
    SW["<b>Service worker</b><br/>the only part that talks to the server"]
    CS --> SW
    SP --> SW
    CS -.-> LOCAL
    SP -.-> LOCAL
  end

  subgraph SRV["Kitty server · Hono on Vercel"]
    direction TB
    AI["<b>AI routes</b><br/>/tour · /tutor · /explain<br/>/ci-explain · /draft-pr"]
    RULES["<b>Rule-based routes</b> (no tokens)<br/>/issues · /search-issues · /preflight"]
    RAG[("Knowledge<br/>BM25 index over PDFs + Pro Git<br/>+ Git/GitHub docs · saved answers<br/>· 30 Git-error rules")]
    GUARD["Every request: rate limit · zod validation<br/>untrusted-text fencing · timeouts + retry"]
    AI --> RAG
  end

  subgraph OUT["External services"]
    direction TB
    GQ["Groq<br/>qwen3.8-27b"]
    BC["glm-5.3-flash (backup)"]
    GH["GitHub REST API<br/>repos · issues · PRs · CI logs · code search"]
    CP["GitHub Copilot<br/>(github.com/copilot)"]
  end

  SW -- "HTTPS, streamed (SSE)" --> AI
  SW --> RULES
  AI --> GH
  RULES --> GH
  AI -- "prompt + retrieved sources" --> GQ
  AI -. "when Groq is at its limit" .-> BC
  CS -. "types the prepared prompt;<br/>you press Enter" .-> CP

  classDef ext fill:#dafbe1,stroke:#1a7f37,color:#1f2328
  classDef srv fill:#ddf4ff,stroke:#0969da,color:#1f2328
  classDef outside fill:#f6f8fa,stroke:#57606a,color:#1f2328
  class CS,SP,SW,LOCAL ext
  class AI,RULES,RAG,GUARD srv
  class GH,GQ,BC,CP outside
  style OUT fill:#f6f8fa,stroke:#57606a,color:#1f2328
  style EXT fill:#f0fff4,stroke:#1a7f37,color:#1a7f37
  style SRV fill:#f0f7ff,stroke:#0969da,color:#0969da
```

The cat and the side panel send requests through the service worker, which is the only part that talks to the server. The server pulls what it needs from GitHub (files, issues, diffs, CI logs), finds the most relevant chunks in a prebuilt BM25 index, and streams the model's answer back over SSE.

- **Grounding:** the PDFs and `*/references/` are chunked into `server/data/index.json` at build time. There's no embeddings endpoint, so retrieval is lexical. The tutor has to cite the chunks it uses.
- **Untrusted input:** repository and page text is fenced off in the prompt, so a README that tries to instruct the model is treated as data.
- **Two model services:** with `GROQ_API_KEY` set, requests go to Groq first: it starts answering in about a second, but its free plan allows only around 8K tokens a minute and 200K a day. When Groq is at its limit (Kitty then skips it for a minute), a request is too big for it (most tours), or it fails before writing anything, GLM answers instead. An answer never mixes the two. `GROQ_MODEL` picks the model; if Groq retires the `qwen/qwen3.8-27b` preview, set it to `llama-3.3-70b-versatile`.
- **Slow or busy model:** GLM's free tier can keep a request in its queue for 2 to 3 minutes before the model starts answering. Kitty waits up to about 4 minutes, shows how long it has been waiting, and doesn't retry a queued request (a retry would start again at the back). 503s are retried after 2, 4 and 8 seconds. While it waits, the chat shows Kitty's saved answer to the closest common question. If it still gets no answer, it falls back to that saved answer; tours fall back to Kitty's own notes for each file.
- **Repeated questions:** the first question of a chat, asked without page or tour context, is answered once by the model and then served from a cache (memory, plus Upstash Redis when connected) for 14 days, so the next person asking the same thing doesn't wait.
- **Keys:** the model API key lives on the server. Users can bring their own key, which is sent as `X-Kitty-Key`.
- **GitHub token:** optional. With `GITHUB_TOKEN` set (a classic token with the `public_repo` scope), the server gets higher rate limits, code search, and full CI logs. Without it, CI explanations only see GitHub's summary.

## Local development

```bash
cd kitty
npm ci
cp server/.env.example server/.env   # set LLM_PROVIDER=glm and BHARATCODE_API_KEY to use the real model
npm run dev -w server                # http://localhost:8787, mock model by default
npm run build:e2e -w extension       # extension build that talks to localhost
```

Load `kitty/extension/dist` as an unpacked extension. A plain `npm run build` points at the hosted server instead.

| Command | |
|---|---|
| `npm test` | Unit tests for server, extension and ingest (network disabled) |
| `npm run eval -w ingest` | Retrieval check: 62 questions, hit@6 must stay at or above 85% |
| `npm run ingest` | Rebuild the knowledge index from the PDFs and references |
| `npm run build-faq -w server` | Regenerate the saved answers in `server/data/faq.json` with the real model |
| `npm run e2e -w extension -- all` | Browser tests, see [extension/e2e/README.md](extension/e2e/README.md) |
| `npm run package -w extension` | Build the release zip |

## Self-hosting on Vercel

- Root directory: `kitty/server`
- Framework preset: Hono
- Install command: `cd .. && npm ci -w server --include-workspace-root`
- Environment: `LLM_PROVIDER=glm`, `BHARATCODE_API_KEY`, optionally `GROQ_API_KEY` (and `GROQ_MODEL`), `GITHUB_TOKEN` and `RATE_LIMIT_PER_MIN`
- Optional shared tour cache: add Upstash Redis from the Vercel Marketplace and connect it to the project. Kitty reads `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`). Without it, tours are cached in memory only.

Then point Kitty at it under Settings → Advanced.

## Cost

Measured on the live model:

| Request | Tokens | Time |
|---|---|---|
| Repo tour | ~10k | first step in ~2 s, all explanations in 20–90 s |
| Chat answer | 3–5k | first words in 3–8 s |
| Saved answer or recognised Git error | 0 | instant |
| Explain this | ~1k | 5–14 s |

Tours are cached per commit, so touring the same repo again is free. With Upstash connected, that cache survives cold starts and every server instance shares it. A tour from the last 14 days is reused for a newer commit as long as every file it visits still exists, and a weekly GitHub Actions job (`warm-tours`) tours the repositories in `server/scripts/popular-repos.json` so their tours are ready before anyone asks.

## Credits

Kitty's knowledge comes from this repo's PDFs and adapted excerpts from [Pro Git](https://git-scm.com/book) by Scott Chacon and Ben Straub ([CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/)), [GitHub Docs](https://github.com/github/docs) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and the [Git documentation](https://git-scm.com/docs) ([GPL-2.0](https://github.com/git/git/blob/master/COPYING)). Each excerpt is attributed in [`Git/references/SOURCES.md`](../Git/references/SOURCES.md). UI icons are [Octicons](https://github.com/primer/octicons) (MIT, GitHub Inc.).
