export interface Env {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  ASSETS?: Fetcher;
  GENERATION_QUEUE?: Queue;

  // Non-secret Wrangler vars
  ENVIRONMENT?: string;
  APP_NAME?: string;
  APP_BASE_URL?: string;

  // Worker secrets (set via `wrangler secret put` or `.dev.vars` locally)
  STUDIO_PASSWORD?: string;
  REPLICATE_API_TOKEN?: string;
  REPLICATE_WEBHOOK_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  DEV_AUTH_BYPASS?: string;
  ENABLE_MOCK_MODE?: string;
}

export interface AuthUser {
  email: string;
  sub: string;
  authMode: 'cloudflare-access' | 'password' | 'dev-bypass';
}

export interface AppVariables {
  user: AuthUser;
  requestId: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
