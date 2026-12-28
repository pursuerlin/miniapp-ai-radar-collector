# AI Radar public collectors

Independent collection and validation for the Mojing AI Radar public data feed. This repository contains server-side collectors and data contracts. The mini-program application and operations backend are maintained separately.

Data is published to https://pursuerlin.github.io/miniapp-ai-radar-data/radar/ after validation. The client endpoint stays unchanged. Existing operational configuration has its own publishing lifecycle and is preserved.

## Operation

- News: every 30 minutes; model catalogue: every 4 hours; full collection: twice daily.
- Automatic runs repair overdue sources independently and retain verified snapshots on source failure, without advancing their observation times.
- skills.sh retired its public 24-hour Skill leaderboard after 2026-12-22: `/api/skills/trending/0` answers `Invalid view`, `/trending` redirects to the home page, and the replacement `/api/v1/skills?view=trending` requires a Vercel OIDC token this collector does not hold. Until an authenticated source exists, `skills-trending:24h` is recorded as `SOURCE_CHANGED` and keeps its last verified rows for seven days. skills.sh reads use a 60-second timeout with retries; a slow answer is never recorded as a redesign.
- The two-hour external heartbeat makes one lightweight AA configuration-list check. A changed model/configuration set triggers the existing full AA collector; score-only changes remain on the normal collection cadence.
- GitHub scheduling is best effort. `workflow_dispatch` with `heartbeat=true` can fill a delayed news slot.
- A one-off `workflow_dispatch` input `restore_evidence_from` takes a full data repository commit SHA and restores that snapshot's verified model-evidence details onto models that currently have none, marked stale. Use it with a profile that includes research and leave it empty otherwise; scheduled runs and heartbeats never use it.
- Tests run on code changes, separately from scheduled collection. Data updates do not build the mini-program.
- Missing AA credentials stop requested media collection explicitly; they are never treated as a successful update.
- The collector waits up to 17 minutes for GitHub Pages and verifies that all required public files match the validated snapshot. Verification failures still fail the run.
- Once public files are verified, temporary source degradation in scheduled and heartbeat runs appears as a warning. An affected news feed older than three hours or three consecutive failed attempts for a source fails the run. When media boards are intact and only official document or registry drift remains, degraded collections count once per six-hour refresh window, so that drift fails the run once after it is sustained across three windows (at least twelve hours) instead of on three quick retries. Manual runs require every selected source to pass. The health feed and diagnostics record source degradation in all cases.
- The existing daily Feishu digest runs at 01:10 UTC; the public-feed freshness check runs at 01:23 UTC and alerts only when news is more than three hours old.
- An external Cloudflare heartbeat dispatches this repository every two hours. It skips fresh news unless a different source needs recovery. Authenticated Feishu approval actions remain in the private application repository.

Repository Secrets: `AA_API_KEY` for the AA media data API; `DATA_REPO_DEPLOY_KEY`, a write deploy key scoped to the public data repository; and `FEISHU_WEBHOOK_URL` for the migrated digest and freshness alerts. No private application checkout or application repository token is needed by these workflows. Runtime secrets must not be placed in config files, snapshots, logs or fixtures.

Standard GitHub-hosted computation for this public repository is free; upstream API terms and artifact-storage limits still apply. Diagnostics expire after three days. GitHub can disable scheduled workflows after 60 days without repository activity; check workflow enablement when investigating a long gap. The external heartbeat provides a separate trigger, rather than a promise of exact execution times.

Maintain collection code in this repository. The private application retains client UI, internal review and operational publishing; internal manual workflows still follow that repository's billing limits. Updating collected JSON does not publish operational drafts or change the mini-program package.

## Local checks

Use Node.js 22+, clone the public data repository into `state/data-site`, then run:

```sh
npm ci --ignore-scripts
node scripts/bootstrap-public-data.mjs
npm test
```

To collect, set `INPUT_PROFILE` to `catalog`, `news`, `aa`, `media`, `research`, `skills` or `all`, supply required credentials privately, and run `node scripts/run-public-collection.mjs`. No automatic notification messages are sent.

## Source terms

Collected model data remains subject to its upstream terms. AIHOT summaries and reports are distributed under Mojing's existing written authorization; that authorization does not grant downstream rights to third-party full articles. Skill catalogue entries link to original authors, immutable source revisions and their licenses. Test fixtures are recorded public source responses. Repository visibility does not replace upstream data or software licenses.
