# Provider entitlement feasibility — 2026-12-02
Status: research checkpoint after Round 12; no new generation adapter or spend authorized.

## Hard product constraints
One clean chat with direct text/image/video delivery, local SQLite and original media, no browser window for normal Send. Existing independently paid Google AI Plus accounts; zero additional spending. Sequential use of each account's entitlement is desired, not literal balance merging. Ownership and personal use are not disputed. The required authorized programmatic interface for consumer generation is not established.

## Findings
- Gemini Developer API / Interactions API supports direct generation and recovery. Google publishes a free tier for Gemini 3.8 Flash text; eligibility/available quota are project-specific. Nano Banana 2.1 and Omni 1.2 Flash are paid-tier models. A free API key does not mean every model is free. Metadata availability does not establish generation entitlement. The existing app already has direct API execution; previous live 429 remains unresolved.
- Google announced recurring developer credits applicable to Gemini API for eligible Pro/Ultra memberships in November 2026. The Egypt plan comparison and Developer Program benefits FAQ list Pro/Ultra, not Plus, for these credits. Verify actual account benefits without upgrading or changing billing. Prepay may require positive prepaid funds; Postpay can incur charges after credits. Do not assume budget alerts are hard caps. Do not stack credits or enable billing.
- Google Identity OAuth verifies identity; no published consumer generation entitlement scope or partner OAuth pass-through found. Gemini CLI individual-account service ended June 18 2026.
- Official Antigravity ACP integration permits interactive single-account usage in compatible clients within its documented scope. No evidence that this grants Flow/Nano Banana/Omni media entitlement. Consumer account automation/rotation and wrapping headless CLI are not supported. Do not implement ACP as a workaround for these limits.
- Third-party web adapters, browser automation and unofficial Flow MCP bridges exist. Their READMEs are self-reported evidence, not permission or verified production capability. They depend on web sessions/private behavior; do not import session credentials, evade controls or add automated account rotation. Open WebUI uses official API connections for Gemini. 
- Local ComfyUI offers an actual programmable local image/video engine (e.g. Wan/LTX). Different models and output quality; GPU, storage, model license and electricity considerations. Not a substitute for Google subscription access and not selected or implemented.
## Decision
No new provider runtime until an authorized interface and zero-additional-spend eligibility are established. No paid live test, account change, key collection, or hosting deployment. Preserve Round 12 secure generated-media retrieval and local data. Do not claim the core blocker is resolved. Next evidence: user can inspect existing Google Developer Program benefits and AI Studio project tier/limits without altering billing. A text-only test may be considered only with verified free-tier eligibility, permitted usage, and explicit user approval; no video/image requests on paid models. For the core media requirement obtain a documented supported interface or evaluate local models only with owner acceptance.
## Sources
- https://one.google.com/intl/ar_eg/about/google-ai-plans/
- https://developers.google.com/profile/help/benefits?hl=en
- https://developers.google.com/profile/help/faq
- https://blog.google/innovation-and-ai/technology/developers-tools/google-cloud-credits-gdp-ai-studio/
- https://ai.google.dev/gemini-api/docs/pricing
- https://aistudio.google.com/docs/get-started
- https://support.google.com/flow/answer/16526234
- https://discuss.ai.google.dev/t/supported-gemini-subscription-access-for-a-third-party-vs-code-extension/189889/2
- https://discuss.ai.google.dev/t/request-conecode-open-source-desktop-ai-coding-workspace-application-for-official-google-ai-subscription-support-in-a-third-party-app-and-confirmation-of-the-acp-route/206509
- https://antigravity.google/docs/faq
- https://antigravity.google/docs/ide/extensions/acp/
- https://discuss.ai.google.dev/t/tos-clarification-parallel-antigravity-acp-sessions-across-multiple-paid-ai-pro-accounts-in-t3-code/200536/2
- https://github.com/google-gemini/gemini-cli/discussions/28017
- https://github.com/open-webui/docs/blob/main/docs/features/chat-conversations/image-generation-and-editing/gemini.mdx
- https://github.com/Comfy-Org/ComfyUI
- https://policies.google.com/terms
