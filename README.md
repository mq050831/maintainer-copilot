# Maintainer Copilot

Paste a GitHub repo URL and get a prioritised triage plan: stale PRs,
duplicate issues, a release-notes draft, and a summary. The analysis is
real: it runs [maintainer-kit](https://github.com/mq050831/maintainer-kit)
v1.2.0 (36 commands, 745 tests), vendored into this repo under
`vendor/maintainer-kit/`, and parses its JSON output.

Built for the Merry Shipmas online hackathon (Dec 13-20, 2026), solo
entry, Open build challenge with the Nebius powerup. For solo
open-source maintainers and one-person companies who maintain GitHub
repos alone: it tells you what to do first instead of drowning in
backlog.

## Run it

Requires Node.js 22 or later. No other setup: the maintainer-kit CLI is
vendored, and the app has zero runtime dependencies.

```sh
npm install
npm test        # build, then run the test suite (19 tests)
npm start       # serves http://localhost:3000
```

Then open http://localhost:3000, paste a repo URL, and press Analyse repo.

Docker works too:

```sh
docker build -t maintainer-copilot .
docker run -p 3000:3000 maintainer-copilot
```

## Environment

| Variable | Purpose |
| --- | --- |
| `PORT` | Port to listen on. Default 3000. |
| `GITHUB_TOKEN` | GitHub token passed through to maintainer-kit. Optional for public repos; without one GitHub's unauthenticated limit (60 requests/hour) applies. |
| `MAINTAINER_KIT_CLI` | Path to a maintainer-kit `dist/cli.js` to use instead of the vendored copy, for development. |

No API key is stored anywhere in this repo. The LLM summary hook is not
wired to any provider yet; see `src/summarize.ts`.

Results are cached per repo for 15 minutes (labelled `cached: true`),
because one analysis is several GitHub API calls and the
unauthenticated limit is small. When GitHub rate-limits the server, the
API answers 429 with a plain explanation instead of failing silently.

Stale thresholds are pinned in this project's `.maintainerkit.json`
(issues 60 days, PRs 30 days). maintainer-kit resolves that config from
the working directory, so the server always runs the CLI from this
project's root; results do not depend on where the server was started.

## Demo mode

Ticking "Demo mode" runs maintainer-kit against its built-in offline
fixtures (the fictional repo `demo/maintainer-kit`). Results are labelled
"Demo data" on the page and `demo: true` in the API response. Demo data is
never mixed with real results.

## How it works

| Piece | File | What it does |
| --- | --- | --- |
| Repo parsing | `src/parseRepo.ts` | Accepts `owner/repo` or a github.com URL, returns owner and repo |
| CLI bridge | `src/kit.ts` | Runs `maintainer-kit triage/stale/release-notes/health --json` as a subprocess and parses the output |
| Vendored CLI | `vendor/maintainer-kit/` | maintainer-kit v1.2.0 compiled output, MIT licensed; see `VENDOR.md` there |
| Plan mapping | `src/plan.ts` | Orders issues P0 to P3, collects stale items and duplicate groups, renders the release-notes draft |
| Summary | `src/summarize.ts` | Rule-based summary now; one marked hook for an LLM provider later |
| Server | `src/server.ts` | Zero-dependency Node HTTP server; `GET /`, `POST /api/analyze`, 15 minute per-repo cache, plain 429 on GitHub rate limit |
| Page | `public/index.html` | Single page, no external requests, tables for the plan, stale items, and duplicates |

## API

`POST /api/analyze` with `{ "repoUrl": "owner/repo", "demo": false }`
returns `{ "repo", "demo", "cached", "plan", "releaseNotesDraft", "summary", "generatedAt" }`.

## Still to build (event window)

- LLM summary via Nebius Token Factory behind the existing hook, rule-based fallback kept
- PR review section (`pr-review` / `review-queue` output)
- First-issue finder and contributor highlights
- First users and real-repo feedback
