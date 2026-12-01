# Gemini ShadowBridge

Local-first Gemini/Flow creative workspace (single user). Initial development branch implements project/chat persistence, drafts, instructions, local account aliases, immutable context packets, manual jobs, state history and imported text with provenance. No Google sign-in, remote generation, or live quota monitoring is implemented.

## Development bootstrap
Use Node.js 24 LTS and npm. Run `npm ci --ignore-scripts` using the committed lockfile. Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, then `npm run test:smoke` and `npm start`. Open http://127.0.0.1:4317. `npm run dev` builds then watches the server (rebuild after UI edits).

Data is outside the checkout, in %LOCALAPPDATA%/GeminiShadowBridge on Windows or ~/.local/share/GeminiShadowBridge elsewhere. Optional absolute SHADOWBRIDGE_DATA_DIR points at a dedicated directory. Never point it into the repository. Stop the process before copying data. Do not expose this application to a LAN or public host.

See [current status](docs/status/current.md) and [architecture](docs/architecture.md). Not a released or fully tested product.

If a crash leaves instance.lock, first verify no ShadowBridge Node process is running, then remove only that lock file from the selected private data directory. Do not remove database, WAL or SHM files. The lock intentionally fails closed; automated stale-lock recovery remains pending.
