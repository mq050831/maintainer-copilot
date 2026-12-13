# Maintainer Copilot — final submission checklist

Submissions open 2026-12-17 01:00 CST, close 2026-12-20 15:59 CST.
Aim to submit Dec 19. Form: https://app.merryshipmas.com/ms/submit?project=maintainer-copilot-a62dad

## Required items (6, as seen in-app Dec 12)

| Item | Value | Status |
| --- | --- | --- |
| Project name | Maintainer Copilot | Prefilled |
| One-line description | Paste a GitHub repo URL and get a prioritised triage plan: stale PRs, duplicate issues, and a release-notes draft. | Drafted in ANSWERS.md, paste at submit time |
| Live link | https://maintainer-copilot-beta.vercel.app | Live, verified Dec 13 |
| Main challenge | Open build | Selected |
| Powerups | Nebius | Selected |
| Public GitHub repo URL | https://github.com/mq050831/maintainer-copilot | Public; code calls Token Factory in src/nebius.ts |

## Optional items

| Item | Status |
| --- | --- |
| Screenshots | Done Dec 13: submission/screenshots/01-landing.png, 02-demo-result.png, 03-real-repo-result.png, 04-summary-label.png |
| 60-second video URL | Script ready in DEMO-SCRIPT.md; still to record and upload (YouTube/Loom/Vimeo/X) |
| Challenge recap / answers | Drafted in ANSWERS.md; update Nebius paragraph if credit lands |
| Traction | Only real numbers: 2 tester notes, both Mostly, fixes shipped v4. No invented users |

## Still to do

- [ ] Redeploy after the Dec 13 demo-badge CSS fix so the live site
      matches the screenshots (Vercel is not git-linked; manual upload)
- [ ] Check Nebius Builder credit daily (cron nebius-builder-credit-watch);
      if summarySource becomes "nebius", update ANSWERS.md and the
      demo script line, retake 04-summary-label.png
- [ ] Record demo video from DEMO-SCRIPT.md, upload, paste URL
- [ ] Daily progress post each day until submission
- [ ] Submit between Dec 17 01:00 and Dec 20 15:59 CST, aim Dec 19
- [ ] After submission: rotate the Nebius API key (it was shared in
      chat on Dec 12) and update the Vercel env var
