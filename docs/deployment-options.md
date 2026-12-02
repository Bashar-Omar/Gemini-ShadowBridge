# ADR — hosting UI without moving the personal workspace
Date: 2026-12-02. Status: local launcher implemented; hosted companion mode proposed, not enabled.
## Requirements
- Existing SQLite schema and data directory, original media and chat continuity remain on owner's PC.
- No CMD on routine launches; no Chrome account window on normal Send.
- Optional personal HTTPS subdomain on existing Hostinger web hosting (50 GB disk, 3072 MB RAM, 2 CPU, 120 processes; owner-supplied specifications).
- No separate provider billing, consumer credential interception or unapproved generation access.
## Authentication and authorization
Google Identity Services / OpenID Connect supports a normal Sign in with Google identity flow. Authentication scopes openid/profile/email do not grant a generation endpoint or entitlement. Additional authorized APIs require the service's supported OAuth scopes and consent. Current Google developer forum guidance explicitly reports no consumer subscription pass-through for third-party apps. A website domain does not grant additional scopes. A future identity-only login would need a configured OAuth client and explicit redirect origins; it must never imply generation entitlement. No OAuth flow added in this round.
## Options
1. Full cloud: conventional HTTPS Node deployment; existing local data would need explicit migration or new cloud storage, real user authentication and authorization, job recovery and remote-media access controls. Rejected as default because user wants local storage and current server is loopback-only.
2. Browser-only local-first web app: hosted static UI; IndexedDB/OPFS or SQLite WASM for data. Browser storage belongs to the origin/profile and can be evicted or cleared; existing Node SQLite, streaming media and filesystem adapters require migration/reimplementation. Not selected for preserving existing disk data.
3. Hosted UI with local companion: preserve current local database/media and loopback engine; hosted frontend calls companion only after explicit device pairing. Most suitable if public subdomain UI is essential. Requires browser permission and secure cross-origin protocol. Not enabled in this round.
4. Local UI and companion in same process: current architecture; one-click local launcher makes ordinary use independent of CMD. Selected now to preserve data/security and avoid speculative network work. Owner can optionally host a static documentation/launch portal, not the live workspace.
## Hostinger constraints
Official documentation supports React/Vite and Fastify/Node 24. Web/cloud Node plans use a 120-second request timeout, no incoming WebSockets and no continuously running background workers. Current provider transport timeout is 240 seconds; unchanged full cloud generation is unsuitable for long requests. Hosted UI alone would have low server resource needs. Generation computation is provider-side, not on Hostinger. Actual throughput depends on other websites, media handling and workload; no load test or guarantee. No plan upgrade warranted for static UI.
## Proposed hosted companion security gates (not code)
- Fixed owner-selected HTTPS origin, versioned protocol, explicit local pairing with short-lived single-use challenge, visible confirmation on local trusted UI, revocation and expiry. No public access to session token, no wildcard CORS, no credentialed cross-origin cookies. Host/Origin and Fetch Metadata validation; strict loopback listen. LNA permission prompt in supported browsers, explicit user consent. No DNS-rebinding bypass, no remote tunnel, no firewall opening.
- Hosted frontend is privileged once paired: compromise of hosting supply chain or scripts can expose local data. Restrict third-party scripts, use hardened CSP, pinned deployment versions, audited releases and minimal scoped capabilities; never use a public landing page as an automatic trust root. Pairing not equivalent to Google login.
- Local assets currently use same-origin cookie/media routes; design cross-origin authenticated media access without long-lived query tokens or leaking credentials to hosted logs. Test large video streaming, range requests, permission denial/revocation, XSS and CSRF, concurrent devices and offline behavior.
- No cloud persistence of prompts, database, originals, profile folders, API keys or local session tokens. Authorized provider calls still transmit necessary request context; local storage does not imply offline AI inference. PC companion must be running; remote device does not see the PC database automatically. If browser-only option selected later, design export/import, checksums, migration and rollback first.
- Keep current session/origin gates intact until exact-origin pairing acceptance tests exist. Do not deploy existing server publicly.
## Sources (checked 2026-12-02)
https://developers.google.com/identity/openid-connect/openid-connect
https://developers.google.com/identity/oauth2/web/guides/overview
https://discuss.ai.google.dev/t/supported-gemini-subscription-access-for-a-third-party-vs-code-extension/189889/2
https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/
https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/
https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
https://www.sqlite.org/wasm/doc/trunk/persistence.md
https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
