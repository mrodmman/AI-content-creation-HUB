# Kraken Creator Studio — Start-to-Finish Setup (No Zero Trust Required)

You can finish the entire setup from **PowerShell** in ~2 minutes — no custom domain and no Cloudflare Zero Trust required.

## Step 1: Connect PowerShell to Cloudflare & Apply Database Schema

Run this in PowerShell:

```powershell
# 1. Clone the repo (or cd into it if you already cloned it) & install dependencies
git clone https://github.com/mrodmman/AI-content-creation-HUB.git
cd AI-content-creation-HUB
npm install

# 2. Log in to Cloudflare (opens your browser once — click Allow)
npx wrangler login

# 3. Apply the D1 database schema (safe to re-run even if already applied)
npx wrangler d1 migrations apply kraken-creator-studio-db --remote
```

## Step 2: Create All Worker Secrets in One Shot

Pick a password for `STUDIO_PASSWORD` (used to unlock the Studio login screen). Leave the others as `"REPLACE_ME"` for now — the app automatically stays in Demo Mode for any token still set to `"REPLACE_ME"`:

```powershell
@{
  STUDIO_PASSWORD          = "ChooseYourStrongPasswordHere"
  REPLICATE_API_TOKEN      = "REPLACE_ME"
  REPLICATE_WEBHOOK_SECRET = "REPLACE_ME"
  TELEGRAM_BOT_TOKEN       = "REPLACE_ME"
  TELEGRAM_CHAT_ID         = "REPLACE_ME"
} | ConvertTo-Json | npx wrangler secret bulk --name ai-content-creation-hub
```

## Step 3: Open Your Studio & Log In

1. Open your Worker URL (`https://ai-content-creation-hub.<your-subdomain>.workers.dev`).
2. Enter your `STUDIO_PASSWORD` to unlock Kraken Creator Studio.
3. Everything works right away in **Demo Mode** so you can explore the Studios, Gallery, and Settings.

## Step 4: Swap In Your Real Tokens Whenever You're Ready

Either edit them in **Cloudflare Dashboard → Workers & Pages → `ai-content-creation-hub` → Settings → Variables and Secrets**, **or** run in PowerShell:

```powershell
npx wrangler secret put REPLICATE_API_TOKEN --name ai-content-creation-hub
npx wrangler secret put TELEGRAM_BOT_TOKEN --name ai-content-creation-hub
npx wrangler secret put TELEGRAM_CHAT_ID --name ai-content-creation-hub
```

Then open **Settings** in the Studio and click **Test Connection** (Replicate) and **Send Test Message** (Telegram).
