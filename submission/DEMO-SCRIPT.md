# Maintainer Copilot — demo video script (60-90 seconds)

Record at https://maintainer-copilot-beta.vercel.app in a clean browser
window, 1280px wide or wider. One take is fine; analysis takes a few
seconds, keep the waiting in or trim it, but do not fake the result.

Before recording: run Demo mode once so the page is warm, then reload.
If live analysis hits the shared GitHub rate limit during recording,
the page falls back to a labelled cached result or a preloaded
example snapshot (buttons under the input: facebook/react,
maintainer-kit, maintainer-copilot) instead of erroring; say so on
camera. Demo mode and snapshots are labelled honestly on the page,
never presented as live data.

## Script

**0:00-0:08 — Landing page, cursor on the repo input**
Narration: "Maintainer Copilot. Paste a GitHub repo URL, get a
prioritised triage plan. No signup, read-only, nothing stored."
Action: type `mq050831/maintainer-kit` into the input.

**0:08-0:18 — Click "Analyse repo", result scrolls into view**
Narration: "This is a real analysis of my own repo, run by
maintainer-kit, the open-source toolkit I maintain."
Action: let the summary card settle; point at the health score line.

**0:18-0:30 — Summary card close-up**
Narration (current state, rule-based): "The summary says what to do
first, and the label under it says who wrote it. Right now it is
rule-based, generated locally: my Nebius Builder Program application
was not approved, so the account has no credit and model calls return
402. The Nebius Token Factory call is already in the public repo and
takes over automatically if the account is ever funded."
Alternate line once AI summary is live: "The summary is written by
Qwen3-30B on Nebius Token Factory, from the deterministic plan below,
and the label under it names the model."

**0:30-0:45 — Scroll to prioritised triage plan and PR review queue**
Narration: "Every issue gets a priority and a plain-language Why.
PRs are queued by review urgency: age, size, whether anyone has
looked yet. Review from the top."
Note: the real maintainer-kit repo currently has no open issues, so
for this section switch to Demo mode (tick the checkbox, Analyse
again) and say "Demo mode, labelled fixture data, shows a busier
repo." The Demo data badge must stay visible on camera.

**0:45-1:00 — Duplicates, good first issues, contributors (demo)**
Narration: "It flags duplicate issues with a similarity score, scores
good first issues for newcomers with the reasons spelled out, and
shows who is carrying the repo."

**0:55-1:05 — Optional: preloaded example snapshot**
Narration: "And if GitHub rate-limits us mid-demo, preloaded example
snapshots keep the page useful, labelled with the date they were
generated."
Action: click the facebook/react preloaded example button; keep the
snapshot banner visible for two seconds.

**1:05-1:20 — Release notes draft, then back to top**
Narration: "And a release-notes draft, ready to paste. Solo
maintainers drown in backlog; this tells you what to do first.
Maintainer Copilot, built for Merry Shipmas, Open build with the
Nebius powerup. Link in the submission."

Total narration is about 80 seconds at a calm pace. Trim the waiting
time between click and result if it runs long; keep the summary
source label on screen for at least two seconds.
