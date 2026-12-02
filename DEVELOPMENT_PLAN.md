# Kraken Creator Studio — Development Plan

## Milestone Goal

Deliver a working, private, always-online Cloudflare Workers web application where the creator can import any Replicate model, configure its dynamically rendered parameters, submit permitted image/video generations asynchronously, archive outputs permanently in private Cloudflare R2, browse them in a studio Gallery, and automatically receive them via Telegram.

---

## Phase Breakdown & Status

### Phase 1 — Foundation, Visual Design, Worker Architecture, D1/R2 & Auth
- [x] Initialize repository with Vite, React 19, TypeScript, Tailwind CSS v4, and `@cloudflare/vite-plugin`
- [x] Design dark charcoal + violet/electric-blue creative studio interface & reusable component primitives
- [x] Author complete D1 SQL migration (`migrations/0001_initial.sql`) covering all 14 core domain tables + webhook idempotency & rate-limit tables
- [x] Configure `wrangler.jsonc` for Workers + Static Assets + D1 + private R2 + optional Queue consumer
- [x] Implement Cloudflare Access RS256 JWKS JWT verification middleware (`Cf-Access-Jwt-Assertion`) with strict fail-closed production defaults

### Phase 2 — Replicate Connection, Dynamic Model Manager & Schema Forms
- [x] Verify official Replicate HTTP API documentation (`/v1/models`, `/v1/predictions`, `/v1/files`, `/v1/webhooks/default/secret`)
- [x] Implement provider-agnostic `MediaProviderAdapter` interface + `ReplicateProviderAdapter` + clearly labeled `MockReplicateProviderAdapter` for Demo Mode
- [x] Build Dynamic Model Manager (paste Replicate URL or `owner/model[:version]`, auto-detect category, edit, duplicate, enable/disable, favorite, inspect schema, manual version refresh preserving saved configs)
- [x] Build OpenAPI input schema parser & `DynamicSchemaForm` (text, multiline prompt, numbers, sliders, toggles, dropdowns, single/multi file uploads to private R2, Gallery asset picker, Common vs Advanced drawer, validated JSON fallback editor)

### Phase 3 — Image Studio, Video Studio, Image Editing, Async Jobs, Private R2 & Gallery
- [x] Build Image Studio, Video Studio, and Image Editing workspaces with per-model saved settings, Model Presets, and cross-studio reuse
- [x] Implement async prediction lifecycle (`pending` → `starting` → `processing` → `succeeded` / `failed` / `canceled`) with duplicate-submit idempotency (`client_request_id`), verified HMAC-SHA256 webhooks, and polling fallback
- [x] Upload private reference images directly via Replicate Files API (`POST /v1/files`) so private R2 never needs public exposure
- [x] Archive Replicate outputs permanently to private R2 before 1-hour expiry and stream via authenticated `/api/media/:id`
- [x] Build responsive Gallery with search, media type/model/date/favorite/collection filters, bulk actions, and full-screen `MediaLightbox`

### Phase 4 — Telegram Bot Integration
- [x] Verify official Telegram Bot API limits (10 MB `sendPhoto`, 50 MB `sendVideo`/`sendDocument`, 1,024-char captions, `sendMediaGroup`)
- [x] Build `Settings` Telegram controls (global enable, auto-send images/videos, metadata toggle, prompt privacy default-off, failure alerts, manual-only mode)
- [x] Implement **Send Test Message** connection verification
- [x] Implement automatic & manual Telegram delivery with deduplication, oversized file secure Studio link fallback, independent delivery tracking, and retry controls

### Phase 5 — Prompt Library, Character Profiles, Model Presets & Usage/Costs
- [x] Build Prompt Library (create, edit, duplicate, categorize, tag, favorite, load in studio)
- [x] Build Character Profiles (authorized likeness consent gate, trigger words, appearance/clothing/tattoo/voice notes, private R2 reference images, one-click Studio preset)
- [x] Build Usage & Costs dashboard (daily/monthly runs, estimated vs confirmed spend, budget limits & expensive-job confirmation, R2 storage usage, Telegram delivery rates)

### Phase 6 — Testing, Mobile Optimization, Security Review & Deployment Readiness
- [x] Implement automated Vitest test suites (OpenAPI schema parser, webhook HMAC verification, SSRF & upload magic-byte security, Telegram method/caption compliance, Demo PNG integrity)
- [x] Verify responsive desktop sidebar + mobile collapsible drawer & touch-friendly forms
- [x] Verify `tsc --noEmit`, `vitest run`, and `vite build` end-to-end
- [ ] User approval required before deploying to production (`studio.kbkcompanies.com`)
