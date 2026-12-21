<div align="center">

# GitKitty

Open a GitHub repo and Kitty shows you which files to read first and how they fit together.

**[Try a three-file tour without installing anything](docs/sample-tour.md)** · [Install the Chrome extension](#install-kitty) · [Git notes](#learning-material)

[Add a tour to your repository with GitHub Actions](#github-action)

[![Tour this repo with GitKitty](https://img.shields.io/badge/tour%20this%20repo-GitKitty-1f883d)](https://kitty-server.vercel.app/tour/Krish6115/GitKitty)
[![GitKitty on GitHub Marketplace](https://img.shields.io/badge/GitHub%20Marketplace-GitKitty-6f42c1?logo=github)](https://github.com/marketplace/actions/gitkitty-repository-tour)
[![Release](https://img.shields.io/github/v/release/Krish6115/GitKitty)](https://github.com/Krish6115/GitKitty/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

<a href="docs/kitty-promo.mp4"><img src="docs/kitty-promo.gif" alt="Kitty touring a repository, answering a Git question, finding an issue and checking a pull request" width="820"></a>

</div>

## Kitty

Kitty is a Chrome extension for github.com. It works on the page you already have open:

- **Repo tours.** Click the cat on any repository and it walks you through the files worth reading first: README, build setup, entry point, core modules, tests and CI. Press **Play tour** in the side panel to have Kitty read it aloud and open each file for you, using a voice on your computer. At the end, a three-question quiz checks which file does what.
- **Ask Kitty.** A side-panel chat for Git questions. Answers cite the notes and docs they come from. Paste a Git error and it tells you what happened and how to recover.
- **Explain this.** Select a command, diff or PR text and get a short explanation. Commands are labelled *safe*, *rewrites history* or *can lose work*.
- **Learn tab.** Short lessons, quizzes, and a practice mode where you can run `reset`, `rebase` or a force push against a simulated repo and watch the commit graph.
- **Contributing help.** Find beginner-friendly issues, get the files and git commands for fixing one, and check your pull request for the usual review comments before you open it.
- **On GitHub pages.** Hover buttons like *Sync fork* or *Squash and merge* to see the git equivalent, ask why a CI run failed, or let the cat point out where things are on the page.

Kitty explains and guides; it doesn't write code. When you ask for code, it hands the request to GitHub Copilot.

## Install Kitty

Download the [Chrome extension ZIP](https://github.com/Krish6115/GitKitty/releases/download/v0.10.0/kitty-extension-v0.10.0.zip), unzip it, open `chrome://extensions`, turn on Developer mode and choose **Load unpacked**. You can also press `Alt+K` (`MacCtrl+K` on macOS) to open Kitty anytime.

Architecture, local setup and self-hosting are in [kitty/README.md](kitty/README.md).

## GitHub Action

Give new contributors a starting point in your codebase. The Action generates a [tour like this one](https://kitty-server.vercel.app/tour/Krish6115/GitKitty) for a public repository. Anyone can read it in a browser.

Save this as `.github/workflows/tour.yml` on your default branch.

```yaml
name: Repository tour
on:
  workflow_dispatch:
  schedule:
    - cron: '17 5 * * 1'

permissions: {}

jobs:
  tour:
    runs-on: ubuntu-latest
    steps:
      - uses: Krish6115/GitKitty@v1.0.0
        id: kitty
        with:
          generate-tour: 'true'
```

Open **Actions → Repository tour → Run workflow**. Copy the Markdown badge from the run summary into your README once. The weekly run checks the default branch and reuses a cached tour when the files still match. The URL stays the same.

The Action sends the repository owner and name to GitKitty's [hosted service](https://kitty-server.vercel.app/privacy), which reads public files to generate the tour. It needs no checkout, token or API key. Private and internal repositories are unsupported. The hosted cache can expire, so keep the schedule enabled and rerun if the page becomes unavailable.

Set `generate-tour: 'false'` to check an existing page without requesting generation. Both modes verify the public page before returning `steps.kitty.outputs.tour-url` and `steps.kitty.outputs.badge`. A missing page or incomplete generation fails the step.

The run summary links to the files as they appear in the tour. Use `steps.kitty.outputs.tour-sha` to get that commit in another step. It can be older than the current branch tip when GitKitty reuses a tour.

The example uses [v1.0.0](https://github.com/Krish6115/GitKitty/releases/tag/v1.0.0). To pin the Action to a specific commit, replace `v1.0.0` with its full commit SHA.

## Learning material

| File | Contents |
|---|---|
| [`Git/Git_GitHub_101.pdf`](Git/Git_GitHub_101.pdf) | Basics: CLI, init/clone/commit/push, branching, PRs |
| [`Git/Git_Github Notes.pdf`](Git/Git_Github%20Notes.pdf) | Workflow notes and command reference |
| [`Git/git-cheat-sheet-education.pdf`](Git/git-cheat-sheet-education.pdf) | GitHub's cheat sheet |
| [`Git/git_missing_topics.pdf`](Git/git_missing_topics%28other%20than%20101%2Cnotes%2Ccheatsheet%29.pdf) | Reflog, cherry-pick, bisect, blame, amend, `gh`, SSH, `.gitignore` |
| [`Scenario-Based_Guide/git_scenarios.pdf`](Scenario-Based_Guide/git_scenarios.pdf) | Ten real-world scenarios, from first setup to bisect |
| [`*/references/`](Git/references/) | Excerpts from Pro Git, GitHub Docs and the git docs (each keeps its license) |

## Quick reference

```bash
git add .
git commit -m "feat: your change"
git pull --rebase    # if someone pushed first
git push
```

`git restore <file>` drops unsaved edits, `git reset --soft HEAD~1` undoes the last commit but keeps its changes, and `git revert <sha>` undoes a commit that's already pushed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues labelled [good first issue](https://github.com/Krish6115/GitKitty/labels/good%20first%20issue) are a good place to start.

## License

MIT. The reference excerpts keep their own licenses; see [`Git/references/SOURCES.md`](Git/references/SOURCES.md).
