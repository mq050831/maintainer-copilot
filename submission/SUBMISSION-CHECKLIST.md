# Maintainer Copilot — final submission checklist

Submissions open 2026-12-17 01:00 CST, close 2026-12-20 15:59 CST.
Aim to submit Dec 19. Form: https://app.merryshipmas.com/ms/submit?project=maintainer-copilot-a62dad

## Required items (6, as seen in-app Dec 12)

| Item | Value | Status |
| --- | --- | --- |
| Project name | Maintainer Copilot | Prefilled |
| One-line description | Paste a GitHub repo URL and get a prioritised triage plan: stale PRs, duplicate issues, and a release-notes draft. | Drafted in ANSWERS.md, paste at submit time |
| Live link | https://maintainer-copilot-beta.vercel.app | Live, verified Dec 18 (snapshot fallback included) |
| Main challenge | Open build | Selected |
| Powerups | Nebius | Selected |
| Public GitHub repo URL | https://github.com/mq050831/maintainer-copilot | Public; code calls Token Factory in src/nebius.ts |

## Optional items

| Item | Status |
| --- | --- |
| Screenshots | Refreshed Dec 18 from the current build (headless Chromium, visually verified): 01-landing.png (preloaded example buttons), 02-demo-result.png, 03-real-repo-result.png, 04-summary-label.png, 05-snapshot-result.png (snapshot label banner) |
| 60-second video URL | Script ready in DEMO-SCRIPT.md; still to record and upload (YouTube/Loom/Vimeo/X) |
| Challenge recap / answers | Drafted in ANSWERS.md; Nebius paragraph updated Dec 17 (Builder not approved) |
| Traction | Only real numbers: 11 real users counted by the /u.js visitor counter as of Dec 18; 3 tester notes received, fixes shipped v4 and Dec 17 caching/snapshots. No invented users |

## Still to do

- [x] Redeployed Dec 17 with stale-if-error caching and preloaded
      snapshots; live site verified Dec 18 (Vercel is not
      git-linked; manual upload each time)
- [x] Nebius Builder application not approved Dec 15; credit watch
      cron removed Dec 16. Summary stays rule-based and labelled
- [ ] Record demo video from DEMO-SCRIPT.md, upload, paste URL
- [x] Daily progress posts through v9 (Dec 18); one more on submit day if needed
- [ ] Submit between Dec 17 01:00 and Dec 20 15:59 CST, aim Dec 19
- [ ] After submission: rotate the Nebius API key (it was shared in
      chat on Dec 12) and update the Vercel env var
