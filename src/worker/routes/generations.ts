import { Hono } from 'hono';
import { z } from 'zod';
import {
  checkRateLimit,
  redactSecrets,
  verifyReplicateWebhook,
} from '../lib/security';
import { getMediaProvider } from '../providers';
import { normalizeReplicatePrediction } from '../providers/replicate';
import {
  cancelGenerationJob,
  getJobById,
  listJobs,
  pollGenerationJob,
  submitGenerationJob,
  syncPredictionResult,
} from '../services/jobs';
import { deliverJobMediaToTelegram } from '../services/telegram';
import type { AppEnv } from '../types';

export const generationRoutes = new Hono<AppEnv>();

const submitSchema = z.object({
  modelId: z.string().min(1),
  studioType: z.enum(['image', 'video', 'edit', 'upscale', 'audio', 'other']).default('image'),
  inputParams: z.record(z.unknown()),
  sendToTelegram: z.boolean().default(true),
  characterProfileId: z.string().nullable().optional(),
  clientRequestId: z.string().min(8).max(128).optional(),
  confirmedExpensive: z.boolean().optional(),
});

generationRoutes.get('/', async (c) => {
  const studioType = c.req.query('studioType');
  const status = c.req.query('status');
  const modelId = c.req.query('modelId');
  const limit = Number.parseInt(c.req.query('limit') || '30', 10);
  const offset = Number.parseInt(c.req.query('offset') || '0', 10);

  const jobs = await listJobs(c.env.DB, {
    studioType,
    status,
    modelId,
    limit: Number.isFinite(limit) ? limit : 30,
    offset: Number.isFinite(offset) ? offset : 0,
  });

  return c.json({ jobs });
});

generationRoutes.post('/', async (c) => {
  const user = c.get('user');
  const rl = await checkRateLimit(c.env.DB, `generate:${user.sub}`, 30, 60_000);
  if (!rl.allowed) {
    return c.json({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }, 429);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid generation request.', details: parsed.error.flatten() }, 400);
  }

  try {
    const execCtx = (() => {
      try {
        return c.executionCtx;
      } catch {
        return undefined;
      }
    })();

    const result = await submitGenerationJob(c.env, execCtx, {
      ...parsed.data,
      createdBy: user.email,
      requestOrigin: new URL(c.req.url).origin,
    });
    return c.json(result, result.deduplicated ? 200 : 202);
  } catch (err) {
    const msg = err instanceof Error ? redactSecrets(err.message) : 'Failed to submit generation.';
    if (msg.startsWith('CONFIRM_EXPENSIVE:')) {
      return c.json(
        {
          error: msg.slice('CONFIRM_EXPENSIVE:'.length),
          code: 'CONFIRM_EXPENSIVE',
        },
        409,
      );
    }
    return c.json({ error: msg }, 400);
  }
});

generationRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const poll = c.req.query('poll') === 'true';

  const job = poll
    ? await pollGenerationJob(c.env, id)
    : await getJobById(c.env.DB, id);

  if (!job) {
    return c.json({ error: 'Generation job not found.' }, 404);
  }
  return c.json({ job });
});

generationRoutes.post('/:id/poll', async (c) => {
  const id = c.req.param('id');
  const job = await pollGenerationJob(c.env, id);
  if (!job) {
    return c.json({ error: 'Generation job not found.' }, 404);
  }
  return c.json({ job });
});

generationRoutes.post('/:id/cancel', async (c) => {
  const id = c.req.param('id');
  const job = await cancelGenerationJob(c.env, id);
  if (!job) {
    return c.json({ error: 'Generation job not found.' }, 404);
  }
  return c.json({ job });
});

generationRoutes.post('/:id/send-telegram', async (c) => {
  const id = c.req.param('id');
  const job = await getJobById(c.env.DB, id);
  if (!job) {
    return c.json({ error: 'Generation job not found.' }, 404);
  }
  if (job.status !== 'succeeded' || job.assets.length === 0) {
    return c.json({ error: 'Only completed generations with stored media can be sent to Telegram.' }, 400);
  }

  const body = (await c.req.json().catch(() => ({}))) as { assetId?: string };
  const targetAssets = body.assetId
    ? job.assets.filter((a) => a.id === body.assetId)
    : job.assets;

  if (targetAssets.length === 0) {
    return c.json({ error: 'Target asset not found on this generation.' }, 404);
  }

  const result = await deliverJobMediaToTelegram(c.env, {
    job: {
      id: job.id,
      modelDisplayName: job.modelDisplayName,
      prompt: job.prompt,
      completedAt: job.completedAt || job.updatedAt,
      seed: job.seed,
      estimatedCostUsd: job.estimatedCostUsd,
      confirmedCostUsd: job.confirmedCostUsd,
      sendToTelegram: true,
      studioType: job.studioType,
    },
    assets: targetAssets.map((a) => ({
      id: a.id,
      r2Key: a.r2Key,
      mediaType: a.mediaType,
      mimeType: a.mimeType,
      originalFilename: a.originalFilename,
      fileSizeBytes: a.fileSizeBytes,
      title: a.title,
    })),
    triggerType: 'manual',
  });

  const updatedJob = await getJobById(c.env.DB, id);
  return c.json({ ...result, job: updatedJob }, result.ok ? 200 : 502);
});

/**
 * Verified Replicate webhook handler.
 * Publicly reachable by Replicate (exempt from Cloudflare Access user session),
 * strictly protected by HMAC-SHA256 signature verification, replay-window timestamp check,
 * and `webhook-id` idempotency table.
 */
export const webhookRoutes = new Hono<AppEnv>();

webhookRoutes.post('/replicate', async (c) => {
  const rawBody = await c.req.text();
  const webhookId = c.req.header('webhook-id') ?? null;
  const webhookTimestamp = c.req.header('webhook-timestamp') ?? null;
  const webhookSignature = c.req.header('webhook-signature') ?? null;

  const provider = getMediaProvider(c.env, 'replicate');
  const signingSecret = await provider.getWebhookSigningSecret();
  if (!signingSecret) {
    return c.json({ error: 'Webhook signing secret is unavailable.' }, 503);
  }

  const verification = await verifyReplicateWebhook({
    webhookId,
    webhookTimestamp,
    webhookSignature,
    rawBody,
    signingSecret,
  });

  if (!verification.valid) {
    return c.json({ error: verification.reason || 'Invalid webhook signature.' }, 401);
  }

  // Idempotency guard keyed on webhook-id
  if (webhookId) {
    const alreadySeen = await c.env.DB.prepare(
      'SELECT webhook_id FROM webhook_events WHERE webhook_id = ?',
    )
      .bind(webhookId)
      .first<{ webhook_id: string }>();
    if (alreadySeen) {
      return c.json({ ok: true, deduplicated: true });
    }
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON payload.' }, 400);
  }

  const normalized = normalizeReplicatePrediction(payload);
  if (!normalized.id) {
    return c.json({ error: 'Missing prediction ID in webhook payload.' }, 400);
  }

  const jobRow = await c.env.DB.prepare(
    'SELECT id FROM generation_jobs WHERE provider_prediction_id = ?',
  )
    .bind(normalized.id)
    .first<{ id: string }>();

  if (webhookId) {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO webhook_events (webhook_id, provider, prediction_id, event_status) VALUES (?, ?, ?, ?)',
    )
      .bind(webhookId, 'replicate', normalized.id, normalized.status)
      .run();
  }

  if (!jobRow) {
    return c.json({ ok: true, ignored: true });
  }

  await syncPredictionResult(c.env, jobRow.id, normalized);
  return c.json({ ok: true, jobId: jobRow.id, status: normalized.status });
});
