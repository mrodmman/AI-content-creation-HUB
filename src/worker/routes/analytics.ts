import { Hono } from 'hono';
import { z } from 'zod';
import type { UsageSummary } from '../../shared/types';
import { getJobById } from '../services/jobs';
import { getAppSettings, updateAppSettings } from '../services/settings';
import { deliverJobMediaToTelegram, listTelegramDeliveries } from '../services/telegram';
import type { AppEnv } from '../types';

export const analyticsRoutes = new Hono<AppEnv>();

const settingsPatchSchema = z.object({
  telegram: z
    .object({
      enabled: z.boolean().optional(),
      autoSendImages: z.boolean().optional(),
      autoSendVideos: z.boolean().optional(),
      includeMetadata: z.boolean().optional(),
      includePrompt: z.boolean().optional(),
      sendFailureNotifications: z.boolean().optional(),
      manualOnly: z.boolean().optional(),
    })
    .optional(),
  budget: z
    .object({
      dailyLimitUsd: z.number().min(0).max(100000).optional(),
      monthlyLimitUsd: z.number().min(0).max(1000000).optional(),
      expensiveConfirmThresholdUsd: z.number().min(0).max(1000).optional(),
      enforceHardStop: z.boolean().optional(),
    })
    .optional(),
  studio: z
    .object({
      defaultAspectRatio: z.string().max(32).optional(),
      defaultPollIntervalMs: z.number().min(1000).max(30000).optional(),
      showDemoBanner: z.boolean().optional(),
    })
    .optional(),
});

analyticsRoutes.get('/settings', async (c) => {
  const settings = await getAppSettings(c.env.DB);
  return c.json({ settings });
});

analyticsRoutes.patch('/settings', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid settings payload.', details: parsed.error.flatten() }, 400);
  }
  const current = await getAppSettings(c.env.DB);
  const settings = await updateAppSettings(c.env.DB, {
    telegram: parsed.data.telegram
      ? { ...current.telegram, ...parsed.data.telegram }
      : undefined,
    budget: parsed.data.budget ? { ...current.budget, ...parsed.data.budget } : undefined,
    studio: parsed.data.studio ? { ...current.studio, ...parsed.data.studio } : undefined,
  });
  return c.json({ settings });
});

analyticsRoutes.get('/usage', async (c) => {
  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = `${today.slice(0, 7)}%`;
  const settings = await getAppSettings(c.env.DB);

  const [totals, todayStats, monthStats, storageStats, telegramStats, byModelRes, dailyRes] =
    await Promise.all([
      c.env.DB.prepare(
        `SELECT
          COUNT(*) AS total_count,
          SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded_count,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_count,
          COALESCE(SUM(COALESCE(estimated_cost_usd, 0)), 0) AS total_est,
          COALESCE(SUM(COALESCE(confirmed_cost_usd, 0)), 0) AS total_conf
         FROM usage_records`,
      ).first<Record<string, number>>(),
      c.env.DB.prepare(
        `SELECT
          COUNT(*) AS cnt,
          COALESCE(SUM(COALESCE(estimated_cost_usd, 0)), 0) AS est
         FROM usage_records WHERE recorded_date = ?`,
      )
        .bind(today)
        .first<Record<string, number>>(),
      c.env.DB.prepare(
        `SELECT
          COUNT(*) AS cnt,
          COALESCE(SUM(COALESCE(estimated_cost_usd, 0)), 0) AS est,
          COALESCE(SUM(COALESCE(confirmed_cost_usd, 0)), 0) AS conf
         FROM usage_records WHERE recorded_date LIKE ?`,
      )
        .bind(monthPrefix)
        .first<Record<string, number>>(),
      c.env.DB.prepare(
        `SELECT
          COUNT(*) AS cnt,
          COALESCE(SUM(file_size_bytes), 0) AS bytes
         FROM media_assets WHERE is_deleted = 0`,
      ).first<Record<string, number>>(),
      c.env.DB.prepare(
        `SELECT
          SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent_cnt,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_cnt
         FROM telegram_deliveries`,
      ).first<Record<string, number>>(),
      c.env.DB.prepare(
        `SELECT
          ur.model_id,
          ur.model_identifier,
          COALESCE(m.display_name, ur.model_identifier) AS model_display_name,
          COUNT(*) AS total_runs,
          SUM(CASE WHEN ur.status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded_runs,
          SUM(CASE WHEN ur.status = 'failed' THEN 1 ELSE 0 END) AS failed_runs,
          COALESCE(SUM(COALESCE(ur.estimated_cost_usd, 0)), 0) AS est_cost,
          COALESCE(SUM(COALESCE(ur.confirmed_cost_usd, 0)), 0) AS conf_cost
         FROM usage_records ur
         LEFT JOIN models m ON m.id = ur.model_id
         GROUP BY ur.model_id, ur.model_identifier
         ORDER BY total_runs DESC
         LIMIT 20`,
      ).all<Record<string, unknown>>(),
      c.env.DB.prepare(
        `SELECT
          recorded_date,
          COUNT(*) AS total_runs,
          SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded_runs,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_runs,
          COALESCE(SUM(COALESCE(estimated_cost_usd, 0)), 0) AS est_cost
         FROM usage_records
         GROUP BY recorded_date
         ORDER BY recorded_date DESC
         LIMIT 14`,
      ).all<Record<string, unknown>>(),
    ]);

  const summary: UsageSummary = {
    todayCount: Number(todayStats?.cnt ?? 0),
    monthCount: Number(monthStats?.cnt ?? 0),
    totalCount: Number(totals?.total_count ?? 0),
    succeededCount: Number(totals?.succeeded_count ?? 0),
    failedCount: Number(totals?.failed_count ?? 0),
    todayEstimatedCostUsd: Number(todayStats?.est ?? 0),
    monthEstimatedCostUsd: Number(monthStats?.est ?? 0),
    monthConfirmedCostUsd: Number(monthStats?.conf ?? 0),
    totalEstimatedCostUsd: Number(totals?.total_est ?? 0),
    totalConfirmedCostUsd: Number(totals?.total_conf ?? 0),
    storageBytesUsed: Number(storageStats?.bytes ?? 0),
    storageAssetCount: Number(storageStats?.cnt ?? 0),
    telegramSentCount: Number(telegramStats?.sent_cnt ?? 0),
    telegramFailedCount: Number(telegramStats?.failed_cnt ?? 0),
    byModel: (byModelRes.results ?? []).map((r) => ({
      modelId: r.model_id ? String(r.model_id) : null,
      modelIdentifier: String(r.model_identifier),
      modelDisplayName: String(r.model_display_name),
      totalRuns: Number(r.total_runs ?? 0),
      succeededRuns: Number(r.succeeded_runs ?? 0),
      failedRuns: Number(r.failed_runs ?? 0),
      estimatedCostUsd: Number(r.est_cost ?? 0),
      confirmedCostUsd: Number(r.conf_cost ?? 0),
    })),
    dailySeries: (dailyRes.results ?? [])
      .map((r) => ({
        date: String(r.recorded_date),
        totalRuns: Number(r.total_runs ?? 0),
        succeededRuns: Number(r.succeeded_runs ?? 0),
        failedRuns: Number(r.failed_runs ?? 0),
        estimatedCostUsd: Number(r.est_cost ?? 0),
      }))
      .reverse(),
    budget: settings.budget,
  };

  return c.json({ usage: summary });
});

analyticsRoutes.get('/telegram/deliveries', async (c) => {
  const limit = Math.min(Math.max(Number.parseInt(c.req.query('limit') || '50', 10) || 50, 1), 150);
  const deliveries = await listTelegramDeliveries(c.env.DB, limit);
  return c.json({ deliveries });
});

analyticsRoutes.post('/telegram/deliveries/:id/retry', async (c) => {
  const deliveryId = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM telegram_deliveries WHERE id = ?')
    .bind(deliveryId)
    .first<Record<string, unknown>>();
  if (!existing) {
    return c.json({ error: 'Delivery record not found.' }, 404);
  }
  if (!existing.job_id) {
    return c.json({ error: 'Only generation deliveries can be retried here.' }, 400);
  }

  const job = await getJobById(c.env.DB, String(existing.job_id));
  if (!job || job.assets.length === 0) {
    return c.json({ error: 'Associated generation media no longer exists in storage.' }, 404);
  }

  const targetAssets = existing.media_asset_id
    ? job.assets.filter((a) => a.id === String(existing.media_asset_id))
    : job.assets;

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
    assets: (targetAssets.length > 0 ? targetAssets : job.assets).map((a) => ({
      id: a.id,
      r2Key: a.r2Key,
      mediaType: a.mediaType,
      mimeType: a.mimeType,
      originalFilename: a.originalFilename,
      fileSizeBytes: a.fileSizeBytes,
      title: a.title,
    })),
    triggerType: 'retry',
    existingDeliveryId: deliveryId,
    attemptCount: Number(existing.attempt_count ?? 1) + 1,
  });

  return c.json(result, result.ok ? 200 : 502);
});
