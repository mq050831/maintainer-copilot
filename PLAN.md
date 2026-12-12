# Maintainer Copilot — Merry Shipmas build plan

Event window: Dec 13 02:00 to Dec 20 15:59 (GMT+8). Solo entry.
Skeleton verified Dec 12: 16 tests passing (`npm test`).

## The one structural risk to fix first

The app shells out to a sibling maintainer-kit checkout
(`../../codex-maintainer/maintainer-kit/dist/cli.js`, overridable with
`MAINTAINER_KIT_CLI`). That works on this machine and nowhere else:
judges and first users cannot run it. Day 1 must make the project
self-contained before any new feature.

| Option | Cost | Note |
| --- | --- | --- |
| Vendor maintainer-kit `dist/` into this repo | Small | Zero runtime deps, keeps real logic, check MIT licence attribution |
| Publish maintainer-kit to npm, depend on it | Medium | Cleaner story, needs npm account and a release |
| Reimplement triage calls against GitHub API | Large | Throws away 655 tested lines of logic; do not |

Recommended: vendor first, publish later only if time remains.

## Day by day

| Day | Date (GMT+8) | Build | Done when |
| --- | --- | --- | --- |
| 1 | Dec 13 | Self-contained packaging; deploy a public URL; cache per repo (15 min) and surface GitHub rate-limit errors plainly | A stranger can open the URL, paste a public repo, get a plan |
| 2 | Dec 14 | LLM summary provider behind the existing hook in `src/summarize.ts`, rule-based fallback kept | Summary is model-written when a key exists, identical offline behaviour when it does not |
| 3 | Dec 15 | PR review section (`review-queue` / `pr-review` JSON) | Page shows which PRs to review first and why |
| 4 | Dec 16 | First-issue finder and contributor highlights; page polish (tables, tidy, no stray punctuation) | Demo looks finished on one screen |
| 5 | Dec 17 | First users: post where maintainers are (dev.to follow-up, X, relevant Discords), collect 3 to 5 real repo runs | At least 3 people who are not HanBin have run it |
| 6 | Dec 18 | Fix what real users hit; README with screenshots and the honest maintainer-kit numbers (29 commands, 655 tests) | No known crash on a busy repo |
| 7 | Dec 19 to 20 15:59 | Submission packaging per the organisers' rules once published; final demo run; buffer | Submitted before Dec 20 15:59 with hours to spare |

Token Radar ($1,325 make.fun bounty) closes Dec 14 18:00 during Day 2;
no action needed, grading runs on its own, results due by Dec 28.

## Credits decision tree (do not block Day 1 on this)

| What HanBin finds in app.merryshipmas.com | Day 2 provider choice |
| --- | --- |
| OpenAI API credits unlocked | OpenAI model via `LLM_API_KEY`, cheap model, capped tokens per summary |
| Only Nebius compute | Nebius-hosted open model, same hook |
| Nothing unlocked | Ship rule-based summary, label it honestly, revisit if credits appear |

The $100 figure is not guaranteed; the claim path comes from a tracker
that checked the organisers' X post, not from an official page.
Submission platform and judging criteria were still unpublished as of
Dec 12; check inside the app and in organiser email on Day 1.

## Still HanBin's calls

| Decision | Why it is his |
| --- | --- |
| Start Day 1 at Dec 13 02:00 sharp, or after waking | His sleep, his call; the plan works either way |
| Log in to app.merryshipmas.com, finish onboarding, pick a challenge | His account; Muse has not logged in |
| Any deployment account, domain, or spending | Money and accounts need his explicit go-ahead |
| Creating a public GitHub repo for this project | Not yet authorised; local only so far |

## Vendor route verified Dec 12 evening (isolated copy, project untouched)

Vendoring was tested in a throwaway copy outside this repo: maintainer-kit
`dist/` with test files stripped is 468K, plus its MIT LICENSE. With
`MAINTAINER_KIT_CLI` pointing at the vendored `dist/cli.js`, all 16 copilot
tests pass, so Day 1 packaging is a copy plus a path change, not a rewrite.
One trap found: `.maintainerkit.json` (60/30-day stale thresholds) must ship
with the app; without it the demo test sees 1 stale PR instead of 0 because
default thresholds apply. The server already reads `PORT` from the
environment and has zero runtime dependencies, so any Node host works; the
remaining Day 1 blocker is only HanBin's choice of deployment account.
