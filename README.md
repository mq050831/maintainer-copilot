# Maintainer Copilot

Paste a GitHub repo URL and get a prioritised triage plan: stale PRs,
duplicate issues, a PR review queue, good first issues, contributor
highlights, a release-notes draft, and a summary. The analysis is real: it runs
[maintainer-kit](https://github.com/mq050831/maintainer-kit)
v1.2.0 (36 commands, 745 tests), vendored into this repo under
`vendor/maintainer-kit/`, and parses its JSON output.

The summary is written by a Nebius Token Factory model when
`NEBIUS_API_KEY` is configured, and labelled as such with the model
name. Without a key, or if that call fails, the summary is rule-based
and labelled rule-based. The label always matches what actually ran;
an AI summary is never fabricated.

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
npm test        # build, then run the test suite (49 tests)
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
| `NEBIUS_API_KEY` | Nebius Token Factory API key. When set, the summary is written by a Nebius-hosted open model via `https://api.tokenfactory.nebius.com/v1/chat/completions` and labelled with the model name. When unset, or if the call fails or times out (15s cap), the rule-based summary is used and labelled rule-based. |
| `NEBIUS_MODEL` | Optional model override. Default `Qwen/Qwen3-30B-A3B-Instruct-2507`. |
| `NEBIUS_BASE_URL` | Optional API base override. Default `https://api.tokenfactory.nebius.com/v1`. |

No API key is stored anywhere in this repo. The model only receives a
compact digest of the deterministic plan (counts, health score, top
issue and PR titles); no issue bodies and no secrets are sent.

Results are cached per repo for 15 minutes (labelled `cached: true`),
because one analysis is several GitHub API calls and the
unauthenticated limit is small. The last successful analysis per repo
is also kept for 24 hours as a stale-if-error fallback: if a fresh run
fails (rate limit or otherwise), the older result is served labelled
`stale: true` with `cachedAt` and a notice on the page ("Showing a
cached result from ... — GitHub rate limit reached, live data will
refresh later."), never presented as live. Bundled preloaded example
snapshots (`snapshots/`, real analyses of facebook/react,
mq050831/maintainer-kit, and mq050831/maintainer-copilot generated
ahead of time; regenerate with `node scripts/generate-snapshots.mjs`)
cover the no-cache case: on a rate limit the snapshot is served
labelled `snapshot: true` with its generation date, and the page's
"Try a preloaded example" buttons request one directly. Only when
neither fallback exists does the API answer 429 with a plain
explanation instead of failing silently.
The PR review queue, good first issues, and contributor highlights are
best-effort: the review queue makes the most API calls, so if one of
those runs fails the rest of the plan still stands and that section is
labelled unavailable rather than shown as empty. If the Nebius summary
call fails, the server log records the HTTP status and error category
(never the key) and the summary falls back to rule-based.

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
| CLI bridge | `src/kit.ts` | Runs `maintainer-kit triage/stale/release-notes/health/review-queue/first-issue/contributors --json` as a subprocess and parses the output |
| Vendored CLI | `vendor/maintainer-kit/` | maintainer-kit v1.2.0 compiled output, MIT licensed; see `VENDOR.md` there |
| Plan mapping | `src/plan.ts` | Orders issues P0 to P3, collects stale items, duplicate groups, the PR review queue, good first issues, and contributor highlights, renders the release-notes draft |
| Summary | `src/summarize.ts` | Rule-based summary, plus provider plumbing that labels the summary source honestly |
| Nebius provider | `src/nebius.ts` | Nebius Token Factory chat completions call behind `NEBIUS_API_KEY`, compact plan digest, 15s timeout, rule-based fallback |
| Server | `src/server.ts` | Zero-dependency Node HTTP server; `GET /`, `POST /api/analyze`, 15 minute per-repo cache, 24h stale-if-error fallback, preloaded snapshot fallback, plain 429 when neither exists |
| Page | `public/index.html` | Single page, no external requests, tables for the plan, PR review queue, stale items, duplicates, good first issues, and contributors |

## API

`POST /api/analyze` with `{ "repoUrl": "owner/repo", "demo": false }`
returns `{ "repo", "demo", "cached", "stale", "snapshot", "cachedAt",
"notice", "plan", "releaseNotesDraft", "summary", "summarySource",
"summaryModel", "summaryLatencyMs", "generatedAt" }`. Sending
`{ "snapshot": true }` returns the bundled preloaded example for that
repo when one exists, labelled with `snapshotGeneratedAt`.
`summarySource` is `"nebius"` when a Nebius model wrote the summary
(`summaryModel` names it, `summaryLatencyMs` is the measured provider
call duration, also shown on the page) and `"rule-based"` otherwise.

## Still to build (event window)

- First users and real-repo feedback
