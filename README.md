# Gemini ShadowBridge

Local-first Gemini/Flow creative workspace (single user). Initial development branch implements project/chat persistence, drafts, instructions, local account aliases, immutable context packets, manual jobs, state history and imported text and media with provenance, project media gallery, reviews and immutable reference manifests. No Google sign-in, remote generation, or live quota monitoring is implemented.

## Development bootstrap
Use Node.js 24 LTS and npm. Run `npm ci --ignore-scripts` using the committed lockfile. Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run test:smoke` and `npm start`. Open http://127.0.0.1:4317. `npm run dev` builds then watches the server (rebuild after UI edits).

Data is outside the checkout, in %LOCALAPPDATA%/GeminiShadowBridge on Windows or ~/.local/share/GeminiShadowBridge elsewhere. Optional absolute SHADOWBRIDGE_DATA_DIR points at a dedicated directory. Never point it into the repository. Stop the process before copying data. Do not expose this application to a LAN or public host.

See [current status](docs/status/current.md) and [architecture](docs/architecture.md). Not a released or fully tested product.

If a crash leaves instance.lock, first verify no ShadowBridge Node process is running, then remove only that lock file from the selected private data directory. Do not remove database, WAL or SHM files. The lock intentionally fails closed; automated stale-lock recovery remains pending.

## Manual media workflow (Round 2)
Select a project and chat, import a reference in Project media, approve or annotate it, and add it to the draft. Choose an account alias and operation; save project instructions and prepare the manual job. Download the original references from its saved manifest and attach them in the official Google UI yourself. After submitting yourself, mark the local job submitted. Download the actual result from Google and import it in the job; image/video result type must match the selected operation. The original bytes and SHA-256 are stored locally. Select a gallery item for preview/download, review, or archive. Archiving preserves historical links. No automatic routing, provider login or credit consumption is implemented.
Supported containers: PNG, JPEG, WebP, MP4 and WebM; 25 MiB image, 250 MiB video, 10 GiB total unique blobs. Signatures/basic container structure and hashes are checked, not full decoder integrity, source authenticity or exact model capability. One result per manual media job, up to eight selected references; filenames normalized for safe download. Import one file at a time. Media directory is private and contains original bytes.
## Upgrade from Round 1
Stop the running process first, verify the Git working tree is clean, and take a complete offline copy of the configured private data directory (default Windows: %LOCALAPPDATA%/GeminiShadowBridge) to a new external directory. Include database, WAL/SHM if present, media and other data. Never delete the database or reuse a stale lock; verify the process is stopped. Use git pull --ff-only, npm ci --ignore-scripts, npm run build, npm start. Migration 003 is additive; 001 and 002 remain unchanged. Do not downgrade the upgraded database in place. If rollback is necessary, use a separate copy of the pre-upgrade backup with the previous code. Built-in backup/restore tooling is not implemented yet.
## Browser QA
Run `npm run build`, then `npx playwright install chromium` (Linux may need `--with-deps`), then `npm run test:e2e`. The test creates an isolated temporary database and media directory and binds port 4318, not the owner app at 4317. No Google requests or credits. CI runs the same suite.
