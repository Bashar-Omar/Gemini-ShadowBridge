# Round 1 — local workspace foundation and manual jobs
Date: 2026-12-01. Branch: feat/mvp-local-workspace; draft PR #1.
## Implemented
S0/S1 and substantial S2: React UI, SQLite migrations 001/002, project/chat create, rename, archive/restore, versioned instructions and draft save, append conversation notes, account aliases with confirmation/disable, manually observed account-wide quota, saved deterministic context packets, durable manual jobs with immutable account binding, state events, restart reconciliation and imported text provenance. Image/video jobs remain pending until validated media import; no live provider connection or generation.
## Evidence
Commit 16e35937ff6a452211886b7759d47df713436485: initial CI passed Linux and Windows, runs 46755437067 and 46755462163. Expanded jobs commit 592093acae3b3a1743e2631a528d2a73f9f7249b had a regression in disabled-account error priority; fixed in 8594a43fac37773121010242371f120eeb659f52. Run 46756397489 Linux passed npm install, lint, typecheck, six node:test cases, Vite build and one production static smoke test; npm reported zero vulnerabilities at install. Committed lockfile derived from this exact run, checked root manifest, registry URLs and integrity fields. New CI uses npm ci and audit; see PR checks for current head results, not just previous commits.
## Remaining
S2 remaining: capability registry and richer scope/reset observations, pagination, context asset selection, full UI design and e2e. S3: validated image/video import, immutable hash-based media store, job completion and gallery/approval, crash cleanup, asset provenance. S4: backups/restore/export, accessibility, Windows owner smoke test and release gates. P1 optional official API; no consumer credential collection, automatic quota switching or hosting changes.
## Next exact steps
1. Verify current PR head checks including clean install and audit; fix failures before merge.
2. Add migration 003 for asset blobs/assets/job links and context reference selection. Build one complete manual media-import vertical slice with tests.
3. Verify owner browser workflow when requested; do not spend credits or claim live generation without evidence.
