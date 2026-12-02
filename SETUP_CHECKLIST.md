# Kraken Creator Studio — Remaining Setup Checklist

Quick checklist of what is left to finish setting up your live Cloudflare deployment (`ai-content-creation-hub`).

## 1. Database & Storage (D1 + R2)
- [ ] Confirm the latest Cloudflare Workers Build deployed cleanly and provisioned both `kraken-creator-studio-media` (R2) and `kraken-creator-studio-db` (D1).
- [ ] Apply [`migrations/0001_initial.sql`](./migrations/0001_initial.sql) in **Cloudflare Dashboard → Storage & Databases → D1 SQL Database → `kraken-creator-studio-db` → Console** (skip if already executed).
- [ ] *(Recommended)* Copy the provisioned D1 **Database ID** (UUID) back into `wrangler.jsonc` under `d1_databases[0].database_id` so CLI migration commands (`npm run db:migrate:remote`) target the exact database.

## 2. Cloudflare Worker Secrets
In **Workers & Pages → `ai-content-creation-hub` → Settings → Variables and Secrets**, add these **encrypted secrets** (never commit them to git):
- [ ] `REPLICATE_API_TOKEN` — From https://replicate.com/account/api-tokens (leave unset only for Demo/Mock Mode).
- [ ] `TELEGRAM_BOT_TOKEN` — Bot token from `@BotFather`.
- [ ] `TELEGRAM_CHAT_ID` — Target Telegram chat or channel ID.
- [ ] `CF_ACCESS_TEAM_DOMAIN` — Your Zero Trust team URL (e.g. `https://<your-team>.cloudflareaccess.com`).
- [ ] `CF_ACCESS_AUD` — Application Audience (`AUD`) tag from your Cloudflare Access app.
- [ ] *(Optional)* `REPLICATE_WEBHOOK_SECRET` — Replicate `whsec_...` signing key (if omitted, the Worker fetches and caches it automatically from Replicate).

## 3. Cloudflare Access (Zero Trust Auth)
The Worker fails closed on `/api/*` unless requests carry a valid Cloudflare Access JWT.
- [ ] In **Cloudflare Zero Trust → Access → Applications**, create a **Self-hosted** application for your Studio domain (e.g. `studio.kbkcompanies.com`) with an **Allow** policy for your account.
- [ ] Add a **Bypass** policy (or separate path application) specifically for `/api/webhooks/replicate` so Replicate's servers can deliver completion webhooks (protected by HMAC-SHA256 signature verification).
- [ ] Copy the Application **AUD** tag and **Team Domain** into the Worker secrets above.

## 4. Custom Domain & Production Mode
- [ ] Attach your domain under **Workers & Pages → `ai-content-creation-hub` → Settings → Domains & Routes** (or uncomment `routes` in `wrangler.jsonc`).
- [ ] In `wrangler.jsonc`, verify `APP_BASE_URL` matches your live URL and change `"ENVIRONMENT"` from `"development"` to `"production"`.

## 5. Final Verification
- [ ] Open the Studio, go to **Settings**, and click **Test Connection** for Replicate and **Send Test Message** for Telegram.
- [ ] Import a model in **Model Manager** and run one test generation to confirm D1 tracking, R2 media archival, and Telegram delivery.
