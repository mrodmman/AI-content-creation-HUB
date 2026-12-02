# Kraken Creator Studio

**Kraken Creator Studio** is a private, always-online AI media generation web application built on **Cloudflare Workers**, **Cloudflare D1**, **Cloudflare R2**, **Cloudflare Access**, **React + TypeScript + Vite + Tailwind CSS**, the official **Replicate API**, and the official **Telegram Bot API**.

It replaces legacy Google Sheets, Apps Script, and n8n workflows with a unified dark creative studio supporting dynamic Replicate model imports (including custom-trained LoRAs), schema-driven generation forms, permanent private R2 media archival, and automatic Telegram delivery.

---

## Key Features

- **Dynamic Model Manager**: Paste any Replicate URL (`https://replicate.com/owner/model`) or identifier (`owner/model[:version]`) to automatically fetch model metadata, version hash, and OpenAPI input schema via the official Replicate API. Refresh model versions manually without silently overwriting saved configurations.
- **Schema-Driven Generation Forms**: Automatically constructs inputs (multiline prompts, dropdown enums, numeric bounds, sliders, toggles, single/multi-file uploads, Gallery asset pickers, Common vs Advanced collapsible panels, plus a validated Advanced JSON input editor). Preserves per-model last-used parameters and reusable Model Presets.
- **Image Studio, Video Studio, and Image Editing**: Dedicated workspaces with favorite model pills, saved prompts, character profile presets, estimated cost readouts, expensive-job confirmation gates, duplicate submission idempotency, live async status tracking, large previews, and one-click cross-studio reuse (e.g., animate a generated image in Video Studio).
- **Private R2 Media Archival & Gallery**: Generated outputs are downloaded from Replicate before Replicate's 1-hour retention expiry and stored permanently in a **private Cloudflare R2 bucket**, served exclusively through authenticated Worker routes (`/api/media/:id`). Includes search, model/date/type/favorite/collection filters, bulk actions, and full-screen lightbox viewer.
- **Automatic & Manual Telegram Delivery**: Built-in Telegram Bot API pipeline supporting `sendPhoto` (≤10 MB), `sendVideo` (≤50 MB), `sendDocument`, `sendMediaGroup` (2–10 items), secure Studio deep-link fallback for >50 MB files, 1,024-character HTML captions (prompt inclusion disabled by default), automatic deduplication, independent delivery status tracking, retry button, failure alerts, and a **Send Test Message** connection check.
- **Character Profiles & Prompt Library**: Authorized character reference management (enforcing explicit consent confirmation for real-person likenesses), trigger words, style/tattoo/voice notes, private reference images, and categorized reusable prompts.
- **Usage, Costs & Security**: Daily/monthly budget tracking (clearly distinguishing estimated pricing from confirmed billing), R2 storage tracking, Cloudflare Access RS256 JWKS JWT verification, Replicate HMAC-SHA256 webhook verification, SSRF host allowlisting, magic-byte upload validation, and sliding-window rate limiting.

---

## Tech Stack

- **Runtime & Hosting**: Cloudflare Workers + Static Assets (`@cloudflare/vite-plugin`, `wrangler`)
- **Backend Framework**: Hono (Web Standard APIs, zero Node-only runtime dependencies)
- **Database**: Cloudflare D1 (SQLite with SQL migrations in `migrations/`)
- **Media Storage**: Cloudflare R2 (private bucket, authenticated Worker streaming)
- **Authentication**: Cloudflare Access (`Cf-Access-Jwt-Assertion` RS256 JWKS validation)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui-inspired primitives, Lucide icons
- **Integrations**: Official Replicate HTTP API (`/v1/models`, `/v1/predictions`, `/v1/files`, `/v1/webhooks/default/secret`) & Official Telegram Bot API (`https://api.telegram.org/bot<token>/...`)

---

## Local Development

### 1. Install dependencies

```bash
npm install
```

### 2. Configure local environment variables

Copy `.dev.vars.example` to `.dev.vars`:

```bash
cp .dev.vars.example .dev.vars
```

- **Demo / Mock Mode**: Leave `REPLICATE_API_TOKEN` empty in `.dev.vars` to run locally with clearly labeled Demo models, simulated async predictions, real generated PNG files stored in local R2, and simulated Telegram delivery logs.
- **Live API Mode**: Populate `REPLICATE_API_TOKEN`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID` in `.dev.vars` (never commit `.dev.vars`!).

### 3. Apply local D1 database migrations

```bash
npm run db:migrate:local
```

### 4. Start the unified Vite + Cloudflare Worker dev server

```bash
npm run dev
```

### 5. Run automated tests & typechecks

```bash
npm run typecheck
npm test
```

---

## Production Cloudflare Setup & Deployment

> **Important:** Do not commit any real API tokens, bot tokens, or secrets into `wrangler.jsonc` or git history.

### 1. Create Cloudflare D1 Database & R2 Bucket

```bash
npx wrangler d1 create kraken-creator-studio-db
npx wrangler r2 bucket create kraken-creator-studio-media
```

Copy the returned `database_id` into `wrangler.jsonc` (`d1_databases[0].database_id`), and set `"ENVIRONMENT": "production"` for production deployments.

### 2. Apply Production D1 Migrations

```bash
npm run db:migrate:remote
```

### 3. Configure Required Worker Secrets

```bash
npx wrangler secret put REPLICATE_API_TOKEN
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put CF_ACCESS_TEAM_DOMAIN
npx wrangler secret put CF_ACCESS_AUD
```

Optional (recommended for fast webhook verification without an API round-trip):

```bash
# Retrieve your signing key via:
# curl -H "Authorization: Bearer $REPLICATE_API_TOKEN" https://api.replicate.com/v1/webhooks/default/secret
npx wrangler secret put REPLICATE_WEBHOOK_SECRET
```

### 4. Configure Cloudflare Access (Zero Trust)

1. In Cloudflare Zero Trust Dashboard → **Access → Applications → Add an application → Self-hosted**.
2. Set the domain to `studio.kbkcompanies.com` (and uncomment `routes` in `wrangler.jsonc`).
3. Create an Allow policy for your personal email / identity provider.
4. **Important for Replicate Webhooks**: Add a separate Access Application or **Bypass** policy specifically for the path `/api/webhooks/replicate` so Replicate's webhook servers can POST completion callbacks. That endpoint is strictly protected by Replicate's official HMAC-SHA256 signature verification (`webhook-id`, `webhook-timestamp`, `webhook-signature`) and replay-window validation.
5. Copy the Application Audience (`AUD`) Tag into `CF_ACCESS_AUD` and your team domain (`https://<team>.cloudflareaccess.com`) into `CF_ACCESS_TEAM_DOMAIN`.

### 5. Deploy (only when ready & approved)

```bash
npm run deploy
```

---

## Project Documentation

- [`DEVELOPMENT_PLAN.md`](./DEVELOPMENT_PLAN.md) — Phased implementation roadmap & milestone status
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — System architecture, data flow, adapter boundaries, and security controls
- [`CHANGELOG.md`](./CHANGELOG.md) — Version history
