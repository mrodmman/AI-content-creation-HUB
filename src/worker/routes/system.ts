import { Hono } from 'hono';
import type { SystemStatus } from '../../shared/types';
import { checkRateLimit, isMockModeEnabled } from '../lib/security';
import { getMediaProvider } from '../providers';
import { ensureDemoDataSeeded } from '../services/seed';
import { isTelegramConfigured, sendTelegramTestMessage } from '../services/telegram';
import type { AppEnv } from '../types';

export const systemRoutes = new Hono<AppEnv>();

systemRoutes.get('/status', async (c) => {
  const env = c.env;
  const user = c.get('user');
  const mockMode = isMockModeEnabled(env);

  let dbConnected = false;
  try {
    await env.DB.prepare('SELECT 1').first();
    dbConnected = true;
    // Auto-seed starter demo catalog on an empty database so first launch works immediately
    await ensureDemoDataSeeded(env);
  } catch {
    dbConnected = false;
  }

  const baseUrl = (env.APP_BASE_URL || new URL(c.req.url).origin).replace(/\/+$/, '');

  const status: SystemStatus = {
    environment: env.ENVIRONMENT || 'development',
    appName: env.APP_NAME || 'Kraken Creator Studio',
    appBaseUrl: baseUrl,
    webhookEndpoint: `${baseUrl}/api/webhooks/replicate`,
    userEmail: user.email,
    authMode: user.authMode,
    replicateConfigured: Boolean(env.REPLICATE_API_TOKEN && env.REPLICATE_API_TOKEN.trim() !== ''),
    replicateWebhookSecretConfigured: Boolean(
      env.REPLICATE_WEBHOOK_SECRET && env.REPLICATE_WEBHOOK_SECRET.trim() !== '',
    ),
    telegramConfigured: isTelegramConfigured(env),
    mockModeActive: mockMode,
    databaseConnected: dbConnected,
    storageConnected: Boolean(env.MEDIA_BUCKET),
  };

  return c.json(status);
});

systemRoutes.post('/test-replicate', async (c) => {
  const user = c.get('user');
  const rl = await checkRateLimit(c.env.DB, `test-replicate:${user.sub}`, 10, 60_000);
  if (!rl.allowed) {
    return c.json({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }, 429);
  }

  const provider = getMediaProvider(c.env);
  const result = await provider.verifyConnection();
  return c.json({
    ...result,
    mocked: provider.isMock,
  });
});

systemRoutes.post('/test-telegram', async (c) => {
  const user = c.get('user');
  const rl = await checkRateLimit(c.env.DB, `test-telegram:${user.sub}`, 10, 60_000);
  if (!rl.allowed) {
    return c.json({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }, 429);
  }

  const result = await sendTelegramTestMessage(c.env);
  return c.json(result, result.ok ? 200 : 502);
});

systemRoutes.post('/seed-demo', async (c) => {
  const result = await ensureDemoDataSeeded(c.env);
  return c.json(result);
});
