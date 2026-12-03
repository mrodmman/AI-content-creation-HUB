import { Hono } from 'hono';
import { authenticateRequest, redactSecrets } from './lib/security';
import { analyticsRoutes } from './routes/analytics';
import { authRoutes } from './routes/auth';
import { generationRoutes, webhookRoutes } from './routes/generations';
import { characterRoutes, promptRoutes } from './routes/library';
import { collectionRoutes, galleryRoutes, mediaRoutes } from './routes/media';
import { modelRoutes } from './routes/models';
import { systemRoutes } from './routes/system';
import { pollGenerationJob } from './services/jobs';
import type { AppEnv, Env } from './types';

export const app = new Hono<AppEnv>();

// Baseline security headers & request ID on all responses
app.use('*', async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set('requestId', requestId);
  await next();
  c.header('X-Request-Id', requestId);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});

// Publicly reachable verified provider webhooks (authenticated via HMAC-SHA256, not user cookies)
app.route('/api/webhooks', webhookRoutes);

// Built-in password login/logout & auth status endpoints
app.route('/api/auth', authRoutes);

// Authentication guard on all studio API routes (STUDIO_PASSWORD session cookie or Cloudflare Access JWT)
app.use('/api/*', async (c, next) => {
  if (c.req.path.startsWith('/api/webhooks/') || c.req.path.startsWith('/api/auth/')) {
    return next();
  }

  const auth = await authenticateRequest(c.req.raw, c.env);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status as 401 | 500);
  }
  c.set('user', auth.user);
  return next();
});

// Mount studio API route groups
app.route('/api/system', systemRoutes);
app.route('/api/models', modelRoutes);
app.route('/api/generations', generationRoutes);
app.route('/api/media', mediaRoutes);
app.route('/api/gallery', galleryRoutes);
app.route('/api/collections', collectionRoutes);
app.route('/api/prompts', promptRoutes);
app.route('/api/characters', characterRoutes);
app.route('/api', analyticsRoutes);

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'API route not found.' }, 404);
  }
  return c.text('Not Found', 404);
});

app.onError((err, c) => {
  const safeMessage = redactSecrets(err instanceof Error ? err.message : 'Internal server error');
  console.error(`[${c.get('requestId') || 'req'}] Worker error:`, safeMessage);
  return c.json({ error: safeMessage }, 500);
});

export default {
  fetch: app.fetch,
  // Optional Cloudflare Queues consumer for background job polling fallback
  async queue(batch: MessageBatch<{ jobId: string }>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        if (msg.body?.jobId) {
          await pollGenerationJob(env, msg.body.jobId);
        }
        msg.ack();
      } catch {
        msg.retry();
      }
    }
  },
};
