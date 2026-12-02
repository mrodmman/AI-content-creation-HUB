# Changelog

All notable changes to **Kraken Creator Studio** are documented in this file.

## [0.1.0] — Initial Release (Phases 1–6)

### Added
- **Cloudflare Workers Full-Stack Architecture**: Unified React 19 + TypeScript + Vite + Tailwind CSS v4 SPA and Hono Worker API (`@cloudflare/vite-plugin`, `wrangler.jsonc`).
- **Cloudflare D1 Schema (`migrations/0001_initial.sql`)**: Full relational schema covering `models`, `model_versions`, `model_presets`, `generation_jobs`, `generation_outputs`, `media_assets`, `character_profiles`, `character_references`, `saved_prompts`, `collections`, `collection_items`, `telegram_deliveries`, `usage_records`, `app_settings`, `webhook_events`, and `rate_limit_buckets`.
- **Dynamic Model Manager & OpenAPI Schema Form Engine**: Paste Replicate URLs or `owner/model[:version]` identifiers to import live metadata/schemas, manually refresh versions without overwriting saved parameters, manage presets, and dynamically render controls + validated JSON fallback.
- **Image Studio, Video Studio, and Image Editing**: Dark charcoal creative studio UI with violet/electric-blue accents, favorite model chips, saved prompts, character presets, async job polling/webhooks, large media previews, and cross-studio handoffs.
- **Private R2 Archival & Media Gallery**: Permanent storage of generated assets and reference uploads in private R2, served strictly via authenticated `/api/media/:id`, with search, filters, collections, bulk actions, and full-screen lightbox viewer.
- **Official Telegram Bot API Delivery Pipeline**: Test connection button, global & per-generation toggles, `sendPhoto`/`sendVideo`/`sendDocument`/`sendMediaGroup` method selection, 1,024-char HTML captions (prompt disabled by default), oversized secure Studio link fallback, deduplication, failure alerts, and independent retry tracking.
- **Character Profiles, Prompt Library, Generation History & Usage/Costs**: Complete CRUD workflows, real-person consent confirmation gate, estimated vs confirmed cost tracking, daily/monthly budget limits, and expensive-job confirmation dialogs.
- **Security & Testing**: Cloudflare Access RS256 JWKS JWT verification, Replicate HMAC-SHA256 webhook signature & replay verification, SSRF host allowlisting, upload magic-byte verification, sliding-window rate limiting, and automated Vitest test suites.
