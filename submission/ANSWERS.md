# Maintainer Copilot — challenge answers draft

Real numbers only. Nebius status updated Dec 17: Builder application
not approved (Dec 15), so the summary is rule-based and labelled as
such. Recheck `summarySource` on a live run before submitting.

## One-line description

Paste a GitHub repo URL and get a prioritised triage plan: what to
review first, what is stale, what duplicates what, and where a
newcomer can start.

## Who is it for / what problem does it solve

Solo open-source maintainers and one-person companies who maintain
GitHub repos alone. The backlog is not the problem; deciding what to
do first is. Maintainer Copilot turns a repo URL into an ordered
plan: prioritised issues with a plain-language Why for each, a PR
review queue sorted by urgency, stale items needing a
close-or-revive decision, duplicate issue groups, scored good first
issues for new contributors, contributor highlights, and a
release-notes draft. No signup, read-only, nothing stored.

## Open build fit

Open build is a self-chosen app, and this is a small real product
with a named user and a working live link:
https://maintainer-copilot-beta.vercel.app. It is built on
maintainer-kit v1.2.0, my open-source maintainer toolkit (36 CLI
commands, 745 tests), vendored into this repo so the analysis is the
real thing, not a mock. The web app itself is TypeScript on Node 22
with zero runtime dependencies and 49 tests.

## Nebius Token Factory usage (powerup)

The summary at the top of every analysis is written by a Nebius
Token Factory open model when configured. The code path is
`src/nebius.ts` in the public repo: it sends a compact digest of the
deterministic plan (repo, health score, counts, top issue and PR
titles with scores; no issue bodies, no secrets) to
`POST https://api.tokenfactory.nebius.com/v1/chat/completions` with
Bearer auth, model `Qwen/Qwen3-30B-A3B-Instruct-2507` (overridable
via `NEBIUS_MODEL`), temperature 0.3, 15 second timeout. The API key
comes from the `NEBIUS_API_KEY` environment variable in Vercel
production; it is never in the repo.

Honest status as of Dec 17: the key is set and authenticates, and
the model id is accepted, but calls return HTTP 402
insufficient_quota. The Nebius Builder Program application (applied
Dec 12) was not approved on Dec 15, so no credit landed and the
account balance is $0. The app therefore falls back to a
rule-based summary and labels it "Rule-based summary, generated
locally" on the page; when a Nebius model writes it, the label names
the model instead. Non-model text is never presented as AI. If the
account were funded, no code change would be needed: the next
analysis would return `summarySource: "nebius"`.

## Usefulness

Two Merry Shipmas testers tried v2 on Dec 13; both rated it
"Mostly" working. Both praised the prioritised table's Why column
and the good-first-issue scores as what a maintainer reads first.
Both also hit a real bug (duplicate table printing
`#[object Object]`), and one hit the shared GitHub rate limit with
no next step. All three issues were fixed, redeployed, and shipped
as v4 linked to their feedback the same day; the rate-limit error
now explains the shared unauthenticated quota and offers Demo mode.
Feedback loop in-app: given 2/2, received 2/2, fixes 1/1.
A third tester note on Dec 17 hit the GitHub rate limit analysing
facebook/react and suggested caching or preloaded examples so demos
are never blanked by rate limits. That shipped the same day:
stale-if-error caching (last successful result kept 24 hours and
served with a labelled banner when live analysis fails) plus
preloaded example snapshots for facebook/react, maintainer-kit, and
maintainer-copilot, labelled with their generation date and never
presented as live data.

## Craft

Deterministic core, AI only where it helps: the plan comes from
maintainer-kit's tested CLI logic; the model only writes the summary
from that plan, so it cannot invent issues. Best-effort sections
(review queue, good first issues, contributors) are labelled
unavailable on failure instead of shown empty. Per-repo 15-minute
fresh cache with a 24-hour stale-if-error fallback, preloaded
example snapshots for when there is no cache and the rate limit
hits, plain-language rate-limit errors, provider failures logged
with HTTP status, zero runtime dependencies, no SVG, 49 tests
including render-level regressions from tester reports.

## Originality

Maintainer dashboards usually show counts. This one makes decisions:
an ordered do-first list with reasons, duplicate groups with
similarity scores, good-first-issue scoring that explains itself,
and a summary whose source is labelled honestly, including when the
AI is not the one talking.
