# Kraken Creator Studio — Architecture

## 1. High-Level System Architecture

Kraken Creator Studio runs as a single full-stack Cloudflare Worker application serving both the compiled React SPA static assets and the `/api/*` backend router.

```
Browser (Desktop / Mobile)
   │  HTTPS + Cloudflare Access (Cf-Access-Jwt-Assertion)
   ▼
Cloudflare Edge (studio.kbkcompanies.com)
   ├─ Static Assets (React + Vite + Tailwind SPA)
   └─ Worker Backend (Hono Router)
        ├─ Auth Middleware (RS256 JWKS JWT verification)
        ├─ Rate Limiter (D1 sliding window)
        ├─ Provider Adapter Layer (MediaProviderAdapter -> Replicate / Demo Mock)
        ├─ Private Media Service (Cloudflare R2 streaming via /api/media/:id)
        ├─ Telegram Delivery Service (Official Telegram Bot API)
        └─ Verified Webhook Endpoint (/api/webhooks/replicate — HMAC-SHA256)
             │
             ├── Cloudflare D1 (14 domain tables + webhook_events + rate_limit_buckets)
             └── Cloudflare R2 (Private bucket: generated/ & uploads/)
```

---

## 2. Asynchronous Generation & Delivery Lifecycle

1. **Submission (`POST /api/generations`)**:
   - Validates authenticated Cloudflare Access identity, rate limit, budget guardrails, expensive-job confirmation, and schema-required parameters.
   - Deduplicates requests using `client_request_id` (`UNIQUE` in D1) so ambiguous network retries never submit duplicate paid Replicate jobs.
   - Any private reference image (`asset://<id>`) is read from private R2 by the Worker and uploaded directly to Replicate's temporary Files API (`POST /v1/files`) so R2 stays 100% private.
   - Inserts a `pending` row in `generation_jobs` before calling `POST https://api.replicate.com/v1/predictions` (or `POST /v1/models/{owner}/{name}/predictions`) with `webhook` + `webhook_events_filter: ["start", "output", "completed"]`.
   - Returns `202 Accepted` immediately; browser sessions do not stay open for generation completion.

2. **Completion (`POST /api/webhooks/replicate` or `POST /api/generations/:id/poll`)**:
   - Replicate webhooks are verified using official HMAC-SHA256 signing (`webhook-id`, `webhook-timestamp` ±5 min replay window, `webhook-signature` constant-time match) with the secret from `REPLICATE_WEBHOOK_SECRET` or cached from `GET /v1/webhooks/default/secret`.
   - `webhook_events` guarantees strict idempotency on retried webhook deliveries.
   - Polling fallback (`POST /api/generations/:id/poll`) and an optional Cloudflare Queues consumer (`queue()` handler) ensure jobs complete even in local development or if a webhook is delayed.

3. **Permanent R2 Archival**:
   - On `succeeded`, the Worker validates every output URL against the Replicate host allowlist (`replicate.delivery`, `*.replicate.delivery`, `api.replicate.com`), fetches outputs before Replicate's 1-hour expiry, computes SHA-256, and writes them to private R2 (`generated/YYYY-MM/<jobId>/<index>.<ext>`).

4. **Decoupled Telegram Delivery**:
   - Runs inside an isolated `try/catch` after R2 persistence so a Telegram failure **never** marks a completed generation as failed.
   - Deduplicates automatic sends via `idempotency_key = "auto:<jobId>"`.
   - Automatically selects `sendMediaGroup` (2–10 items), `sendPhoto` (≤10 MB JPG/PNG/WebP), `sendVideo` (≤50 MB MP4), `sendDocument` (≤50 MB fallback), or `sendMessage` (authenticated Studio link notice for >50 MB files without exposing R2 publicly).
   - Tracks every attempt independently in `telegram_deliveries` with one-click retry support.

---

## 3. Provider Adapter Extensibility

All provider-specific logic lives behind `src/worker/providers/types.ts` (`MediaProviderAdapter`):
- `ReplicateProviderAdapter` (`src/worker/providers/replicate.ts`)
- `MockReplicateProviderAdapter` (`src/worker/providers/mock.ts`)

Adding future providers (e.g., Fal, Runway, OpenAI) only requires implementing `MediaProviderAdapter` and registering it in `src/worker/providers/index.ts`.

---

## 4. Security Boundaries

- **Zero Secret Leakage**: `REPLICATE_API_TOKEN`, `REPLICATE_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID` live exclusively in Cloudflare Worker secrets (never D1, never client bundles, redacted from logs and error messages).
- **Private R2 Storage**: No public bucket URL or public directory listing; every file is streamed through `/api/media/:id` behind Cloudflare Access authentication with `Cache-Control: private` and `X-Content-Type-Options: nosniff`.
- **SSRF Prevention**: Model imports validate strict `owner/name` syntax; generation inputs reject arbitrary third-party URLs for file parameters; output downloads enforce HTTPS + Replicate delivery hostname allowlisting.
- **Upload Safety**: Reference uploads verify file size limits (≤25 MB), MIME allowlists, and binary magic bytes (rejecting spoofed MIME types), and store under randomized UUID keys.
- **Policy & Consent Guardrails**: No provider safety-filter bypasses are implemented; real-person Character Profiles enforce explicit authorization and consent confirmation on both client and Worker API.
