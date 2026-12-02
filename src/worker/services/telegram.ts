import type {
  TelegramDeliveryRecord,
  TelegramMethod,
  TelegramSettings,
  TelegramTriggerType,
} from '../../shared/types';
import { redactSecrets } from '../lib/security';
import type { Env } from '../types';
import { getAppSettings } from './settings';

// Official Telegram Bot API multipart upload limits
export const TELEGRAM_PHOTO_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const TELEGRAM_MEDIA_MAX_BYTES = 50 * 1024 * 1024; // 50 MB for sendVideo / sendDocument
export const TELEGRAM_CAPTION_MAX_CHARS = 1024;
export const TELEGRAM_MESSAGE_MAX_CHARS = 4096;

interface AssetForTelegram {
  id: string;
  r2Key: string;
  mediaType: string;
  mimeType: string;
  originalFilename: string;
  fileSizeBytes: number;
  title: string;
}

interface JobCaptionMeta {
  jobId: string;
  modelDisplayName: string;
  completedAt: string;
  seed: number | null;
  costUsd: number | null;
  costIsConfirmed: boolean;
  prompt?: string;
}

export function isTelegramConfigured(env: Env): boolean {
  return Boolean(
    env.TELEGRAM_BOT_TOKEN &&
      env.TELEGRAM_BOT_TOKEN.trim() !== '' &&
      env.TELEGRAM_CHAT_ID &&
      env.TELEGRAM_CHAT_ID.trim() !== '',
  );
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildTelegramCaption(
  meta: JobCaptionMeta,
  settings: TelegramSettings,
): string {
  if (!settings.includeMetadata) {
    return '';
  }

  const lines: string[] = [
    `<b>Kraken Creator Studio</b>`,
    `<b>Model:</b> ${escapeHtml(meta.modelDisplayName)}`,
    `<b>Generation ID:</b> <code>${escapeHtml(meta.jobId)}</code>`,
    `<b>Completed:</b> ${escapeHtml(new Date(meta.completedAt).toUTCString())}`,
  ];

  if (meta.seed !== null && meta.seed !== undefined) {
    lines.push(`<b>Seed:</b> <code>${meta.seed}</code>`);
  }

  if (meta.costUsd !== null && meta.costUsd !== undefined) {
    const label = meta.costIsConfirmed ? 'Cost' : 'Est. Cost';
    lines.push(`<b>${label}:</b> $${meta.costUsd.toFixed(4)}`);
  }

  if (settings.includePrompt && meta.prompt && meta.prompt.trim().length > 0) {
    const cleanPrompt = meta.prompt.trim();
    lines.push(`<b>Prompt:</b> ${escapeHtml(cleanPrompt)}`);
  }

  const joined = lines.join('\n');
  if (joined.length <= TELEGRAM_CAPTION_MAX_CHARS) {
    return joined;
  }
  return `${joined.slice(0, TELEGRAM_CAPTION_MAX_CHARS - 1)}…`;
}

export function chooseTelegramMethodForAsset(asset: {
  mediaType: string;
  mimeType: string;
  fileSizeBytes: number;
}): TelegramMethod | 'oversized' {
  if (asset.fileSizeBytes > TELEGRAM_MEDIA_MAX_BYTES) {
    return 'oversized';
  }
  if (asset.mediaType === 'image') {
    const photoCompatible = ['image/jpeg', 'image/png', 'image/webp'].includes(
      asset.mimeType.toLowerCase(),
    );
    if (photoCompatible && asset.fileSizeBytes <= TELEGRAM_PHOTO_MAX_BYTES) {
      return 'sendPhoto';
    }
    return 'sendDocument';
  }
  if (asset.mediaType === 'video') {
    if (asset.mimeType.toLowerCase() === 'video/mp4') {
      return 'sendVideo';
    }
    return 'sendDocument';
  }
  return 'sendDocument';
}

async function callTelegramApi(
  botToken: string,
  method: string,
  body: FormData | Record<string, unknown>,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const url = `https://api.telegram.org/bot${botToken}/${method}`;
  const init: RequestInit =
    body instanceof FormData
      ? { method: 'POST', body }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        };

  const res = await fetch(url, init);
  let json: {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number } | Array<{ message_id?: number }>;
  } = {};

  try {
    json = (await res.json()) as typeof json;
  } catch {
    return { ok: false, error: `Telegram API returned HTTP ${res.status}` };
  }

  if (!res.ok || !json.ok) {
    return {
      ok: false,
      error: redactSecrets(json.description || `Telegram API error (${res.status})`),
    };
  }

  const firstResult = Array.isArray(json.result) ? json.result[0] : json.result;
  return {
    ok: true,
    messageId: firstResult?.message_id ? String(firstResult.message_id) : undefined,
  };
}

export async function recordTelegramDelivery(
  db: D1Database,
  row: {
    id: string;
    jobId: string | null;
    mediaAssetId: string | null;
    triggerType: TelegramTriggerType;
    method: TelegramMethod;
    status: 'pending' | 'sent' | 'failed' | 'skipped';
    telegramMessageId?: string | null;
    caption: string;
    errorMessage?: string | null;
    fileSizeBytes?: number | null;
    attemptCount?: number;
    idempotencyKey?: string | null;
    sentAt?: string | null;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO telegram_deliveries (
        id, job_id, media_asset_id, trigger_type, method, status,
        telegram_message_id, caption, error_message, file_size_bytes,
        attempt_count, idempotency_key, created_at, sent_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        method = excluded.method,
        status = excluded.status,
        telegram_message_id = excluded.telegram_message_id,
        caption = excluded.caption,
        error_message = excluded.error_message,
        file_size_bytes = excluded.file_size_bytes,
        attempt_count = excluded.attempt_count,
        sent_at = excluded.sent_at,
        updated_at = excluded.updated_at`,
    )
    .bind(
      row.id,
      row.jobId,
      row.mediaAssetId,
      row.triggerType,
      row.method,
      row.status,
      row.telegramMessageId ?? null,
      row.caption,
      row.errorMessage ? redactSecrets(row.errorMessage) : null,
      row.fileSizeBytes ?? null,
      row.attemptCount ?? 1,
      row.idempotencyKey ?? null,
      now,
      row.sentAt ?? null,
      now,
    )
    .run();
}

export async function sendTelegramTestMessage(env: Env): Promise<{
  ok: boolean;
  mocked: boolean;
  deliveryId: string;
  messageId?: string;
  error?: string;
}> {
  const deliveryId = crypto.randomUUID();
  const timestamp = new Date().toUTCString();
  const text = [
    `<b>Kraken Creator Studio — Connection Test</b>`,
    `Your Telegram media delivery pipeline is connected and ready.`,
    `<b>Timestamp:</b> ${escapeHtml(timestamp)}`,
  ].join('\n');

  if (!isTelegramConfigured(env)) {
    // Clearly labeled demo simulation when secrets aren't set yet
    await recordTelegramDelivery(env.DB, {
      id: deliveryId,
      jobId: null,
      mediaAssetId: null,
      triggerType: 'test',
      method: 'sendMessage',
      status: 'sent',
      telegramMessageId: `mock-msg-${Date.now()}`,
      caption: '[DEMO MODE] Simulated Telegram connection test (set TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID secrets for live delivery).',
      sentAt: new Date().toISOString(),
    });

    return {
      ok: true,
      mocked: true,
      deliveryId,
      messageId: `mock-msg-${Date.now()}`,
    };
  }

  const res = await callTelegramApi(env.TELEGRAM_BOT_TOKEN as string, 'sendMessage', {
    chat_id: env.TELEGRAM_CHAT_ID,
    text,
    parse_mode: 'HTML',
  });

  await recordTelegramDelivery(env.DB, {
    id: deliveryId,
    jobId: null,
    mediaAssetId: null,
    triggerType: 'test',
    method: 'sendMessage',
    status: res.ok ? 'sent' : 'failed',
    telegramMessageId: res.messageId ?? null,
    caption: text,
    errorMessage: res.error ?? null,
    sentAt: res.ok ? new Date().toISOString() : null,
  });

  return {
    ok: res.ok,
    mocked: false,
    deliveryId,
    messageId: res.messageId,
    error: res.error,
  };
}

export async function sendTelegramFailureNotification(
  env: Env,
  job: {
    id: string;
    modelDisplayName: string;
    errorMessage: string | null;
  },
): Promise<void> {
  const settings = (await getAppSettings(env.DB)).telegram;
  if (!settings.enabled || !settings.sendFailureNotifications) {
    return;
  }

  const idempotencyKey = `failure:${job.id}`;
  const existing = await env.DB.prepare(
    'SELECT id FROM telegram_deliveries WHERE idempotency_key = ?',
  )
    .bind(idempotencyKey)
    .first<{ id: string }>();
  if (existing) return;

  const text = [
    `<b>Kraken Creator Studio — Generation Failed</b>`,
    `<b>Model:</b> ${escapeHtml(job.modelDisplayName)}`,
    `<b>Generation ID:</b> <code>${escapeHtml(job.id)}</code>`,
    `<b>Error:</b> ${escapeHtml((job.errorMessage || 'Unknown generation error').slice(0, 500))}`,
  ]
    .join('\n')
    .slice(0, TELEGRAM_MESSAGE_MAX_CHARS);

  const deliveryId = crypto.randomUUID();
  if (!isTelegramConfigured(env)) {
    await recordTelegramDelivery(env.DB, {
      id: deliveryId,
      jobId: job.id,
      mediaAssetId: null,
      triggerType: 'failure_alert',
      method: 'sendMessage',
      status: 'sent',
      telegramMessageId: `mock-fail-${Date.now()}`,
      caption: `[DEMO MODE] ${text}`,
      idempotencyKey,
      sentAt: new Date().toISOString(),
    });
    return;
  }

  const res = await callTelegramApi(env.TELEGRAM_BOT_TOKEN as string, 'sendMessage', {
    chat_id: env.TELEGRAM_CHAT_ID,
    text,
    parse_mode: 'HTML',
  });

  await recordTelegramDelivery(env.DB, {
    id: deliveryId,
    jobId: job.id,
    mediaAssetId: null,
    triggerType: 'failure_alert',
    method: 'sendMessage',
    status: res.ok ? 'sent' : 'failed',
    telegramMessageId: res.messageId ?? null,
    caption: text,
    errorMessage: res.error ?? null,
    idempotencyKey,
    sentAt: res.ok ? new Date().toISOString() : null,
  });
}

/**
 * Deliver generated media assets to Telegram.
 * - Prevents duplicate automatic deliveries via unique idempotency keys.
 * - Uses sendMediaGroup for 2-10 compatible items within limits, or sendPhoto/sendVideo/sendDocument.
 * - For >50 MB files, sends an authenticated studio deep-link notice via sendMessage (never exposing R2 publicly).
 * - Never throws to fail a completed generation job.
 */
export async function deliverJobMediaToTelegram(
  env: Env,
  params: {
    job: {
      id: string;
      modelDisplayName: string;
      prompt: string;
      completedAt: string;
      seed: number | null;
      estimatedCostUsd: number | null;
      confirmedCostUsd: number | null;
      sendToTelegram: boolean;
      studioType: string;
    };
    assets: AssetForTelegram[];
    triggerType: TelegramTriggerType;
    existingDeliveryId?: string;
    attemptCount?: number;
  },
): Promise<{ ok: boolean; status: 'sent' | 'failed' | 'skipped'; deliveryId?: string; error?: string }> {
  const { job, assets, triggerType } = params;
  const settings = (await getAppSettings(env.DB)).telegram;

  if (assets.length === 0) {
    return { ok: false, status: 'skipped', error: 'No stored media assets found for delivery.' };
  }

  // Enforce global rules for automatic triggers (manual & retry always permitted when triggered explicitly)
  if (triggerType === 'auto') {
    if (!settings.enabled || settings.manualOnly || !job.sendToTelegram) {
      return { ok: true, status: 'skipped' };
    }
    const primaryMediaType = assets[0].mediaType;
    if (primaryMediaType === 'image' && !settings.autoSendImages) {
      return { ok: true, status: 'skipped' };
    }
    if (primaryMediaType === 'video' && !settings.autoSendVideos) {
      return { ok: true, status: 'skipped' };
    }
  }

  // Duplicate automatic delivery guard
  const idempotencyKey =
    triggerType === 'auto' ? `auto:${job.id}` : null;
  if (idempotencyKey) {
    const existing = await env.DB.prepare(
      'SELECT id, status FROM telegram_deliveries WHERE idempotency_key = ?',
    )
      .bind(idempotencyKey)
      .first<{ id: string; status: string }>();
    if (existing) {
      return {
        ok: existing.status === 'sent',
        status: existing.status === 'sent' ? 'sent' : 'skipped',
        deliveryId: existing.id,
      };
    }
  }

  const caption = buildTelegramCaption(
    {
      jobId: job.id,
      modelDisplayName: job.modelDisplayName,
      completedAt: job.completedAt || new Date().toISOString(),
      seed: job.seed,
      costUsd: job.confirmedCostUsd ?? job.estimatedCostUsd,
      costIsConfirmed: job.confirmedCostUsd !== null,
      prompt: job.prompt,
    },
    settings,
  );

  const deliveryId = params.existingDeliveryId || crypto.randomUUID();
  const attemptCount = params.attemptCount ?? 1;
  const totalSize = assets.reduce((sum, a) => sum + a.fileSizeBytes, 0);

  // Determine method
  const canUseMediaGroup =
    assets.length >= 2 &&
    assets.length <= 10 &&
    assets.every((a) => {
      const m = chooseTelegramMethodForAsset(a);
      return m === 'sendPhoto' || m === 'sendVideo';
    });

  const singleMethod = chooseTelegramMethodForAsset(assets[0]);
  const chosenMethod: TelegramMethod = canUseMediaGroup
    ? 'sendMediaGroup'
    : singleMethod === 'oversized'
      ? 'sendMessage'
      : singleMethod;

  // Demo simulation when Telegram secrets are not configured
  if (!isTelegramConfigured(env)) {
    const demoCaption = caption
      ? `${caption}\n\n[DEMO MODE — Configure TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID secrets for live Bot delivery]`
      : '[DEMO MODE — Simulated Telegram delivery]';
    await recordTelegramDelivery(env.DB, {
      id: deliveryId,
      jobId: job.id,
      mediaAssetId: assets[0].id,
      triggerType,
      method: chosenMethod,
      status: 'sent',
      telegramMessageId: `mock-tg-${Date.now()}`,
      caption: demoCaption,
      fileSizeBytes: totalSize,
      attemptCount,
      idempotencyKey,
      sentAt: new Date().toISOString(),
    });
    return { ok: true, status: 'sent', deliveryId };
  }

  try {
    const botToken = env.TELEGRAM_BOT_TOKEN as string;
    const chatId = env.TELEGRAM_CHAT_ID as string;

    // Secure fallback for oversized files (> 50 MB Telegram Bot API cap)
    if (!canUseMediaGroup && singleMethod === 'oversized') {
      const baseUrl = (env.APP_BASE_URL || 'https://studio.kbkcompanies.com').replace(/\/+$/, '');
      const secureNotice = [
        caption || `<b>Kraken Creator Studio</b>`,
        '',
        `File size (${(assets[0].fileSizeBytes / (1024 * 1024)).toFixed(1)} MB) exceeds Telegram's 50 MB Bot API upload limit.`,
        `View & download securely inside Cloudflare Access-protected Studio:`,
        `${escapeHtml(baseUrl)}/?page=gallery&asset=${encodeURIComponent(assets[0].id)}`,
      ]
        .join('\n')
        .slice(0, TELEGRAM_MESSAGE_MAX_CHARS);

      const res = await callTelegramApi(botToken, 'sendMessage', {
        chat_id: chatId,
        text: secureNotice,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });

      await recordTelegramDelivery(env.DB, {
        id: deliveryId,
        jobId: job.id,
        mediaAssetId: assets[0].id,
        triggerType,
        method: 'sendMessage',
        status: res.ok ? 'sent' : 'failed',
        telegramMessageId: res.messageId ?? null,
        caption: secureNotice,
        errorMessage: res.error ?? null,
        fileSizeBytes: assets[0].fileSizeBytes,
        attemptCount,
        idempotencyKey,
        sentAt: res.ok ? new Date().toISOString() : null,
      });

      return { ok: res.ok, status: res.ok ? 'sent' : 'failed', deliveryId, error: res.error };
    }

    if (canUseMediaGroup) {
      const form = new FormData();
      form.append('chat_id', chatId);
      const mediaDescriptors: Array<Record<string, unknown>> = [];

      for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        const obj = await env.MEDIA_BUCKET.get(asset.r2Key);
        if (!obj) {
          throw new Error(`R2 object missing for asset ${asset.id}`);
        }
        const buf = await obj.arrayBuffer();
        const fieldName = `file${i}`;
        form.append(
          fieldName,
          new Blob([buf], { type: asset.mimeType }),
          asset.originalFilename || `output_${i}.png`,
        );

        const itemMethod = chooseTelegramMethodForAsset(asset);
        const descriptor: Record<string, unknown> = {
          type: itemMethod === 'sendVideo' ? 'video' : 'photo',
          media: `attach://${fieldName}`,
        };
        if (i === 0 && caption) {
          descriptor.caption = caption;
          descriptor.parse_mode = 'HTML';
        }
        mediaDescriptors.push(descriptor);
      }

      form.append('media', JSON.stringify(mediaDescriptors));
      const res = await callTelegramApi(botToken, 'sendMediaGroup', form);

      await recordTelegramDelivery(env.DB, {
        id: deliveryId,
        jobId: job.id,
        mediaAssetId: assets[0].id,
        triggerType,
        method: 'sendMediaGroup',
        status: res.ok ? 'sent' : 'failed',
        telegramMessageId: res.messageId ?? null,
        caption,
        errorMessage: res.error ?? null,
        fileSizeBytes: totalSize,
        attemptCount,
        idempotencyKey,
        sentAt: res.ok ? new Date().toISOString() : null,
      });

      return { ok: res.ok, status: res.ok ? 'sent' : 'failed', deliveryId, error: res.error };
    }

    // Single asset delivery (sendPhoto / sendVideo / sendDocument)
    const primary = assets[0];
    const obj = await env.MEDIA_BUCKET.get(primary.r2Key);
    if (!obj) {
      throw new Error(`R2 object missing for asset ${primary.id}`);
    }
    const buf = await obj.arrayBuffer();
    const form = new FormData();
    form.append('chat_id', chatId);

    const fileField =
      chosenMethod === 'sendPhoto'
        ? 'photo'
        : chosenMethod === 'sendVideo'
          ? 'video'
          : 'document';

    form.append(
      fileField,
      new Blob([buf], { type: primary.mimeType }),
      primary.originalFilename || `kraken_${primary.id}`,
    );

    if (chosenMethod === 'sendVideo') {
      form.append('supports_streaming', 'true');
    }
    if (caption) {
      form.append('caption', caption);
      form.append('parse_mode', 'HTML');
    }

    const res = await callTelegramApi(botToken, chosenMethod, form);

    await recordTelegramDelivery(env.DB, {
      id: deliveryId,
      jobId: job.id,
      mediaAssetId: primary.id,
      triggerType,
      method: chosenMethod,
      status: res.ok ? 'sent' : 'failed',
      telegramMessageId: res.messageId ?? null,
      caption,
      errorMessage: res.error ?? null,
      fileSizeBytes: primary.fileSizeBytes,
      attemptCount,
      idempotencyKey,
      sentAt: res.ok ? new Date().toISOString() : null,
    });

    return { ok: res.ok, status: res.ok ? 'sent' : 'failed', deliveryId, error: res.error };
  } catch (err) {
    const errMsg = err instanceof Error ? redactSecrets(err.message) : 'Telegram delivery failed.';
    await recordTelegramDelivery(env.DB, {
      id: deliveryId,
      jobId: job.id,
      mediaAssetId: assets[0].id,
      triggerType,
      method: chosenMethod,
      status: 'failed',
      caption,
      errorMessage: errMsg,
      fileSizeBytes: totalSize,
      attemptCount,
      idempotencyKey,
    });
    return { ok: false, status: 'failed', deliveryId, error: errMsg };
  }
}

export async function listTelegramDeliveries(
  db: D1Database,
  limit = 50,
): Promise<TelegramDeliveryRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT id, job_id, media_asset_id, trigger_type, method, status,
              telegram_message_id, caption, error_message, file_size_bytes,
              attempt_count, idempotency_key, created_at, sent_at, updated_at
       FROM telegram_deliveries
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(limit)
    .all<Record<string, unknown>>();

  return (results ?? []).map((r) => ({
    id: String(r.id),
    jobId: r.job_id ? String(r.job_id) : null,
    mediaAssetId: r.media_asset_id ? String(r.media_asset_id) : null,
    triggerType: r.trigger_type as TelegramTriggerType,
    method: r.method as TelegramMethod,
    status: r.status as TelegramDeliveryRecord['status'],
    telegramMessageId: r.telegram_message_id ? String(r.telegram_message_id) : null,
    caption: String(r.caption ?? ''),
    errorMessage: r.error_message ? String(r.error_message) : null,
    fileSizeBytes: typeof r.file_size_bytes === 'number' ? r.file_size_bytes : null,
    attemptCount: Number(r.attempt_count ?? 1),
    idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
    createdAt: String(r.created_at),
    sentAt: r.sent_at ? String(r.sent_at) : null,
    updatedAt: String(r.updated_at),
  }));
}
