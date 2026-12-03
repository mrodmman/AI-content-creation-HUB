import { parseModelInputSchema } from '../../shared/schemaParser';
import type {
  GenerationJob,
  JobStatus,
  MediaAsset,
  MediaType,
  StudioType,
  TelegramDeliveryRecord,
} from '../../shared/types';
import {
  detectMagicMime,
  isAllowedReplicateMediaUrl,
  redactSecrets,
  safeJsonParse,
  sha256Hex,
} from '../lib/security';
import { getMediaProvider } from '../providers';
import { generateDemoPngBytes } from '../providers/mock';
import type { ProviderPredictionResult } from '../providers/types';
import type { Env } from '../types';
import { getAppSettings } from './settings';
import {
  deliverJobMediaToTelegram,
  sendTelegramFailureNotification,
} from './telegram';

const TERMINAL_STATUSES = new Set<JobStatus>(['succeeded', 'failed', 'canceled']);

function inferMediaTypeFromMime(mime: string, studioType: StudioType): MediaType {
  const lower = mime.toLowerCase();
  if (lower.startsWith('video/')) return 'video';
  if (lower.startsWith('audio/')) return 'audio';
  if (lower.startsWith('image/')) return 'image';
  if (studioType === 'video') return 'video';
  if (studioType === 'audio') return 'audio';
  return 'image';
}

function extensionFromMime(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
  };
  return map[mime.split(';')[0].trim().toLowerCase()] ?? 'bin';
}

function extractLocalAssetId(value: string): string | null {
  if (value.startsWith('asset://')) {
    return value.slice('asset://'.length).trim() || null;
  }
  const match = /^\/api\/media\/([a-zA-Z0-9-]+)(?:\?.*)?$/.exec(value.trim());
  return match ? match[1] : null;
}

/**
 * Resolves any private studio asset references (`asset://<id>` or `/api/media/<id>`)
 * into Replicate Files API URLs so our private R2 bucket is never exposed publicly.
 * Also blocks arbitrary non-HTTPS URLs to prevent SSRF / open proxy abuse.
 */
async function resolveProviderInputParameters(
  env: Env,
  rawInput: Record<string, unknown>,
  inputSchema: Record<string, unknown>,
  provider: ReturnType<typeof getMediaProvider>,
): Promise<Record<string, unknown>> {
  const parsed = parseModelInputSchema(inputSchema);
  const fileKeySet = new Set(parsed.fileFieldKeys);
  const resolved: Record<string, unknown> = {};

  const uploadAssetById = async (assetId: string): Promise<string> => {
    const asset = await env.DB.prepare(
      'SELECT id, r2_key, mime_type, original_filename FROM media_assets WHERE id = ? AND is_deleted = 0',
    )
      .bind(assetId)
      .first<{ id: string; r2_key: string; mime_type: string; original_filename: string }>();
    if (!asset) {
      throw new Error(`Referenced media asset "${assetId}" was not found.`);
    }
    const obj = await env.MEDIA_BUCKET.get(asset.r2_key);
    if (!obj) {
      throw new Error(`Referenced media file is missing in private storage (${asset.id}).`);
    }
    const buf = new Uint8Array(await obj.arrayBuffer());
    return provider.uploadInputFile(
      buf,
      asset.mime_type,
      asset.original_filename || `${asset.id}.png`,
    );
  };

  for (const [key, value] of Object.entries(rawInput)) {
    if (value === undefined || value === null || value === '') continue;

    if (fileKeySet.has(key)) {
      if (Array.isArray(value)) {
        const urls: string[] = [];
        for (const item of value) {
          if (typeof item !== 'string' || !item.trim()) continue;
          const localId = extractLocalAssetId(item);
          if (localId) {
            urls.push(await uploadAssetById(localId));
          } else if (isAllowedReplicateMediaUrl(item) || item.startsWith('mock://')) {
            urls.push(item);
          } else {
            throw new Error(
              `Field "${key}" must reference an uploaded Studio asset rather than an arbitrary external URL.`,
            );
          }
        }
        if (urls.length > 0) resolved[key] = urls;
      } else if (typeof value === 'string') {
        const localId = extractLocalAssetId(value);
        if (localId) {
          resolved[key] = await uploadAssetById(localId);
        } else if (isAllowedReplicateMediaUrl(value) || value.startsWith('mock://')) {
          resolved[key] = value;
        } else {
          throw new Error(
            `Field "${key}" must reference an uploaded Studio asset rather than an arbitrary external URL.`,
          );
        }
      }
      continue;
    }

    resolved[key] = value;
  }

  return resolved;
}

export async function getJobById(
  db: D1Database,
  jobId: string,
): Promise<GenerationJob | null> {
  const row = await db
    .prepare('SELECT * FROM generation_jobs WHERE id = ?')
    .bind(jobId)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const hydrated = await hydrateJobs(db, [row]);
  return hydrated[0] ?? null;
}

export async function listJobs(
  db: D1Database,
  filters: {
    studioType?: string;
    status?: string;
    modelId?: string;
    limit?: number;
    offset?: number;
  } = {},
): Promise<GenerationJob[]> {
  const conditions: string[] = [];
  const binds: unknown[] = [];

  if (filters.studioType && filters.studioType !== 'all') {
    conditions.push('studio_type = ?');
    binds.push(filters.studioType);
  }
  if (filters.status && filters.status !== 'all') {
    conditions.push('status = ?');
    binds.push(filters.status);
  }
  if (filters.modelId && filters.modelId !== 'all') {
    conditions.push('model_id = ?');
    binds.push(filters.modelId);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(filters.limit ?? 30, 1), 100);
  const offset = Math.max(filters.offset ?? 0, 0);

  const { results } = await db
    .prepare(
      `SELECT * FROM generation_jobs ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, limit, offset)
    .all<Record<string, unknown>>();

  return hydrateJobs(db, results ?? []);
}

async function hydrateJobs(
  db: D1Database,
  rows: Record<string, unknown>[],
): Promise<GenerationJob[]> {
  if (rows.length === 0) return [];
  const jobIds = rows.map((r) => String(r.id));
  const placeholders = jobIds.map(() => '?').join(',');

  const [assetsRes, deliveriesRes] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM media_assets WHERE job_id IN (${placeholders}) AND is_deleted = 0 ORDER BY created_at ASC`,
      )
      .bind(...jobIds)
      .all<Record<string, unknown>>(),
    db
      .prepare(
        `SELECT * FROM telegram_deliveries WHERE job_id IN (${placeholders}) ORDER BY created_at DESC`,
      )
      .bind(...jobIds)
      .all<Record<string, unknown>>(),
  ]);

  const assetsByJob = new Map<string, MediaAsset[]>();
  for (const a of assetsRes.results ?? []) {
    const jId = String(a.job_id);
    const list = assetsByJob.get(jId) ?? [];
    list.push({
      id: String(a.id),
      jobId: jId,
      r2Key: String(a.r2_key),
      thumbnailR2Key: a.thumbnail_r2_key ? String(a.thumbnail_r2_key) : null,
      assetKind: a.asset_kind as MediaAsset['assetKind'],
      mediaType: a.media_type as MediaType,
      title: String(a.title ?? ''),
      originalFilename: String(a.original_filename ?? ''),
      mimeType: String(a.mime_type),
      fileSizeBytes: Number(a.file_size_bytes ?? 0),
      width: typeof a.width === 'number' ? a.width : null,
      height: typeof a.height === 'number' ? a.height : null,
      durationSec: typeof a.duration_sec === 'number' ? a.duration_sec : null,
      sha256: a.sha256 ? String(a.sha256) : null,
      isFavorite: Boolean(a.is_favorite),
      createdAt: String(a.created_at),
      updatedAt: String(a.updated_at),
      url: `/api/media/${encodeURIComponent(String(a.id))}`,
    });
    assetsByJob.set(jId, list);
  }

  const deliveriesByJob = new Map<string, TelegramDeliveryRecord[]>();
  for (const d of deliveriesRes.results ?? []) {
    const jId = String(d.job_id);
    const list = deliveriesByJob.get(jId) ?? [];
    list.push({
      id: String(d.id),
      jobId: jId,
      mediaAssetId: d.media_asset_id ? String(d.media_asset_id) : null,
      triggerType: d.trigger_type as TelegramDeliveryRecord['triggerType'],
      method: d.method as TelegramDeliveryRecord['method'],
      status: d.status as TelegramDeliveryRecord['status'],
      telegramMessageId: d.telegram_message_id ? String(d.telegram_message_id) : null,
      caption: String(d.caption ?? ''),
      errorMessage: d.error_message ? String(d.error_message) : null,
      fileSizeBytes: typeof d.file_size_bytes === 'number' ? d.file_size_bytes : null,
      attemptCount: Number(d.attempt_count ?? 1),
      idempotencyKey: d.idempotency_key ? String(d.idempotency_key) : null,
      createdAt: String(d.created_at),
      sentAt: d.sent_at ? String(d.sent_at) : null,
      updatedAt: String(d.updated_at),
    });
    deliveriesByJob.set(jId, list);
  }

  return rows.map((r) => {
    const id = String(r.id);
    return {
      id,
      clientRequestId: r.client_request_id ? String(r.client_request_id) : null,
      provider: String(r.provider ?? 'replicate'),
      providerPredictionId: r.provider_prediction_id ? String(r.provider_prediction_id) : null,
      modelId: r.model_id ? String(r.model_id) : null,
      modelDisplayName: String(r.model_display_name ?? ''),
      modelIdentifier: String(r.model_identifier ?? ''),
      modelVersionHash: r.model_version_hash ? String(r.model_version_hash) : null,
      studioType: (r.studio_type as StudioType) || 'image',
      status: (r.status as JobStatus) || 'pending',
      prompt: String(r.prompt ?? ''),
      inputParams: safeJsonParse<Record<string, unknown>>(String(r.input_params_json ?? '{}'), {}),
      outputUrls: safeJsonParse<string[]>(String(r.output_urls_json ?? '[]'), []),
      errorMessage: r.error_message ? String(r.error_message) : null,
      logs: r.logs ? String(r.logs) : null,
      estimatedCostUsd: typeof r.estimated_cost_usd === 'number' ? r.estimated_cost_usd : null,
      confirmedCostUsd: typeof r.confirmed_cost_usd === 'number' ? r.confirmed_cost_usd : null,
      predictTimeSec: typeof r.predict_time_sec === 'number' ? r.predict_time_sec : null,
      totalTimeSec: typeof r.total_time_sec === 'number' ? r.total_time_sec : null,
      seed: typeof r.seed === 'number' ? r.seed : null,
      sendToTelegram: Boolean(r.send_to_telegram),
      characterProfileId: r.character_profile_id ? String(r.character_profile_id) : null,
      isMock: Boolean(r.is_mock),
      createdBy: String(r.created_by ?? 'studio-user'),
      createdAt: String(r.created_at),
      startedAt: r.started_at ? String(r.started_at) : null,
      completedAt: r.completed_at ? String(r.completed_at) : null,
      updatedAt: String(r.updated_at),
      assets: assetsByJob.get(id) ?? [],
      telegramDeliveries: deliveriesByJob.get(id) ?? [],
    };
  });
}

export interface SubmitGenerationInput {
  modelId: string;
  studioType: StudioType;
  inputParams: Record<string, unknown>;
  sendToTelegram: boolean;
  characterProfileId?: string | null;
  clientRequestId?: string;
  confirmedExpensive?: boolean;
  createdBy: string;
  requestOrigin?: string;
}

export async function submitGenerationJob(
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void } | undefined,
  req: SubmitGenerationInput,
): Promise<{ job: GenerationJob; deduplicated: boolean }> {
  // 1. Duplicate submission guard via client_request_id
  if (req.clientRequestId) {
    const existing = await env.DB.prepare(
      'SELECT id FROM generation_jobs WHERE client_request_id = ?',
    )
      .bind(req.clientRequestId)
      .first<{ id: string }>();
    if (existing) {
      const job = await getJobById(env.DB, existing.id);
      if (job) {
        return { job, deduplicated: true };
      }
    }
  }

  // 2. Load & verify model
  const model = await env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(req.modelId)
    .first<Record<string, unknown>>();
  if (!model) {
    throw new Error('Selected model was not found.');
  }
  if (!model.is_enabled) {
    throw new Error('Selected model is disabled. Enable it in Model Manager before running.');
  }

  // 3. Budget & expensive-job check
  const settings = await getAppSettings(env.DB);
  const inputSchema = safeJsonParse<Record<string, unknown>>(
    String(model.input_schema_json ?? '{}'),
    {},
  );
  const parsedSchema = parseModelInputSchema(inputSchema);
  const outputCount =
    parsedSchema.outputCountKey && typeof req.inputParams[parsedSchema.outputCountKey] === 'number'
      ? Math.max(1, Math.min(8, Math.trunc(req.inputParams[parsedSchema.outputCountKey] as number)))
      : 1;

  const baseCost = typeof model.estimated_cost_usd === 'number' ? model.estimated_cost_usd : null;
  const estimatedCostUsd = baseCost !== null ? Number((baseCost * outputCount).toFixed(4)) : null;

  if (
    estimatedCostUsd !== null &&
    estimatedCostUsd >= settings.budget.expensiveConfirmThresholdUsd &&
    !req.confirmedExpensive
  ) {
    throw new Error(
      `CONFIRM_EXPENSIVE:Estimated generation cost ($${estimatedCostUsd.toFixed(4)}) exceeds your $${settings.budget.expensiveConfirmThresholdUsd.toFixed(2)} confirmation threshold.`,
    );
  }

  if (settings.budget.enforceHardStop && estimatedCostUsd !== null) {
    const today = new Date().toISOString().slice(0, 10);
    const monthPrefix = `${today.slice(0, 7)}%`;
    const [todayRow, monthRow] = await Promise.all([
      env.DB.prepare(
        'SELECT COALESCE(SUM(COALESCE(confirmed_cost_usd, estimated_cost_usd, 0)), 0) as total FROM usage_records WHERE recorded_date = ?',
      )
        .bind(today)
        .first<{ total: number }>(),
      env.DB.prepare(
        'SELECT COALESCE(SUM(COALESCE(confirmed_cost_usd, estimated_cost_usd, 0)), 0) as total FROM usage_records WHERE recorded_date LIKE ?',
      )
        .bind(monthPrefix)
        .first<{ total: number }>(),
    ]);

    if ((todayRow?.total ?? 0) + estimatedCostUsd > settings.budget.dailyLimitUsd) {
      throw new Error(
        `Daily budget limit ($${settings.budget.dailyLimitUsd.toFixed(2)}) would be exceeded.`,
      );
    }
    if ((monthRow?.total ?? 0) + estimatedCostUsd > settings.budget.monthlyLimitUsd) {
      throw new Error(
        `Monthly budget limit ($${settings.budget.monthlyLimitUsd.toFixed(2)}) would be exceeded.`,
      );
    }
  }

  // 4. Validate required schema fields
  for (const field of parsedSchema.fields) {
    if (field.required) {
      const val = req.inputParams[field.key];
      const missing =
        val === undefined ||
        val === null ||
        val === '' ||
        (Array.isArray(val) && val.length === 0);
      if (missing) {
        throw new Error(`Missing required parameter "${field.title}" (${field.key}).`);
      }
    }
  }

  // 5. Persist pending job row BEFORE calling provider (never auto-retry paid API calls)
  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();
  const promptText =
    typeof req.inputParams.prompt === 'string' ? req.inputParams.prompt.trim() : '';
  const provider = getMediaProvider(env, String(model.provider || 'replicate'));

  await env.DB.prepare(
    `INSERT INTO generation_jobs (
      id, client_request_id, provider, model_id, model_display_name, model_identifier,
      model_version_hash, studio_type, status, prompt, input_params_json,
      estimated_cost_usd, send_to_telegram, character_profile_id, is_mock,
      created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      jobId,
      req.clientRequestId ?? null,
      provider.providerName,
      String(model.id),
      String(model.display_name),
      String(model.identifier),
      model.current_version_id ? String(model.current_version_id) : null,
      req.studioType,
      promptText,
      JSON.stringify(req.inputParams),
      estimatedCostUsd,
      req.sendToTelegram ? 1 : 0,
      req.characterProfileId ?? null,
      provider.isMock ? 1 : 0,
      req.createdBy,
      now,
      now,
    )
    .run();

  // Save model last-used parameters (excluding volatile prompt/files if desired, keep tuning settings)
  const tuningSnapshot: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.inputParams)) {
    if (!parsedSchema.fileFieldKeys.includes(k) && k !== 'prompt' && k !== 'seed') {
      tuningSnapshot[k] = v;
    }
  }
  await env.DB.prepare(
    'UPDATE models SET last_used_params_json = ?, last_used_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind(JSON.stringify(tuningSnapshot), now, now, String(model.id))
    .run();

  // 6. Submit asynchronously to provider
  try {
    const providerInput = await resolveProviderInputParameters(
      env,
      req.inputParams,
      inputSchema,
      provider,
    );

    const baseUrl = (env.APP_BASE_URL || req.requestOrigin || '').replace(/\/+$/, '');
    const webhookUrl =
      /^https:\/\//i.test(baseUrl) && !baseUrl.includes('localhost')
        ? `${baseUrl}/api/webhooks/replicate`
        : undefined;

    const prediction = await provider.createPrediction({
      modelIdentifier: String(model.identifier),
      versionHash: model.current_version_id ? String(model.current_version_id) : null,
      isOfficial: Boolean(model.is_official),
      input: providerInput,
      webhookUrl,
    });

    await env.DB.prepare(
      `UPDATE generation_jobs
       SET provider_prediction_id = ?, status = ?, logs = ?, seed = ?, started_at = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        prediction.id,
        prediction.status,
        prediction.logs,
        prediction.seed,
        new Date().toISOString(),
        new Date().toISOString(),
        jobId,
      )
      .run();

    // In Demo Mode, complete asynchronously via waitUntil so users see the full live async lifecycle
    if (provider.isMock) {
      const simulateAsync = async () => {
        await new Promise((r) => setTimeout(r, 900));
        await env.DB.prepare(
          `UPDATE generation_jobs SET status = 'processing', updated_at = ? WHERE id = ? AND status IN ('pending', 'starting')`,
        )
          .bind(new Date().toISOString(), jobId)
          .run();

        await new Promise((r) => setTimeout(r, 1100));
        const mockUrls = Array.from(
          { length: outputCount },
          (_, i) => `mock://generated/${prediction.id}/${i}.png`,
        );
        await syncPredictionResult(env, jobId, {
          id: prediction.id,
          status: 'succeeded',
          outputUrls: mockUrls,
          error: null,
          logs: `[DEMO MODE] Generated ${outputCount} sample output(s) for "${promptText.slice(0, 80)}".`,
          predictTimeSec: 1.9,
          totalTimeSec: 2.3,
          seed: prediction.seed ?? Math.floor(Math.random() * 9999999),
          confirmedCostUsd: null,
          raw: { id: prediction.id, status: 'succeeded', mock: true },
        });
      };

      if (ctx) {
        ctx.waitUntil(simulateAsync());
      } else {
        await simulateAsync();
      }
    } else if (env.GENERATION_QUEUE) {
      // Optional Queue hook for paid Cloudflare Queues deployments
      await env.GENERATION_QUEUE.send({ jobId, predictionId: prediction.id });
    }
  } catch (err) {
    const errMsg = err instanceof Error ? redactSecrets(err.message) : 'Failed to submit prediction.';
    const failedAt = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE generation_jobs SET status = 'failed', error_message = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(errMsg, failedAt, failedAt, jobId)
      .run();

    await recordUsageEntry(env.DB, {
      jobId,
      modelId: String(model.id),
      modelIdentifier: String(model.identifier),
      studioType: req.studioType,
      status: 'failed',
      estimatedCostUsd: 0,
      confirmedCostUsd: null,
      predictTimeSec: null,
      storageBytesDelta: 0,
    });
  }

  const finalJob = await getJobById(env.DB, jobId);
  if (!finalJob) {
    throw new Error('Failed to reload created generation job.');
  }
  return { job: finalJob, deduplicated: false };
}

async function recordUsageEntry(
  db: D1Database,
  entry: {
    jobId: string;
    modelId: string | null;
    modelIdentifier: string;
    studioType: string;
    status: string;
    estimatedCostUsd: number | null;
    confirmedCostUsd: number | null;
    predictTimeSec: number | null;
    storageBytesDelta: number;
  },
): Promise<void> {
  const existing = await db
    .prepare('SELECT id FROM usage_records WHERE job_id = ?')
    .bind(entry.jobId)
    .first<{ id: string }>();
  if (existing) return;

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO usage_records (
        id, job_id, model_id, model_identifier, studio_type, status,
        estimated_cost_usd, confirmed_cost_usd, predict_time_sec,
        storage_bytes_delta, recorded_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      entry.jobId,
      entry.modelId,
      entry.modelIdentifier,
      entry.studioType,
      entry.status,
      entry.estimatedCostUsd,
      entry.confirmedCostUsd,
      entry.predictTimeSec,
      entry.storageBytesDelta,
      now.slice(0, 10),
      now,
    )
    .run();
}

/**
 * Idempotently apply a prediction status update (from either verified Replicate webhook or polling fallback).
 * On `succeeded`: downloads outputs from Replicate to private R2, records DB assets & usage, and triggers Telegram delivery.
 */
export async function syncPredictionResult(
  env: Env,
  jobId: string,
  prediction: ProviderPredictionResult,
): Promise<GenerationJob | null> {
  const row = await env.DB.prepare('SELECT * FROM generation_jobs WHERE id = ?')
    .bind(jobId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const currentStatus = String(row.status) as JobStatus;
  if (TERMINAL_STATUSES.has(currentStatus)) {
    return getJobById(env.DB, jobId);
  }

  const now = new Date().toISOString();
  const studioType = (row.studio_type as StudioType) || 'image';

  // Non-terminal update
  if (!TERMINAL_STATUSES.has(prediction.status)) {
    await env.DB.prepare(
      `UPDATE generation_jobs
       SET status = ?, logs = COALESCE(?, logs), seed = COALESCE(?, seed), updated_at = ?
       WHERE id = ?`,
    )
      .bind(prediction.status, prediction.logs, prediction.seed, now, jobId)
      .run();
    return getJobById(env.DB, jobId);
  }

  // Failed or canceled
  if (prediction.status === 'failed' || prediction.status === 'canceled') {
    await env.DB.prepare(
      `UPDATE generation_jobs
       SET status = ?, error_message = ?, logs = COALESCE(?, logs),
           predict_time_sec = COALESCE(?, predict_time_sec),
           total_time_sec = COALESCE(?, total_time_sec),
           completed_at = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        prediction.status,
        prediction.error,
        prediction.logs,
        prediction.predictTimeSec,
        prediction.totalTimeSec,
        now,
        now,
        jobId,
      )
      .run();

    await recordUsageEntry(env.DB, {
      jobId,
      modelId: row.model_id ? String(row.model_id) : null,
      modelIdentifier: String(row.model_identifier),
      studioType,
      status: prediction.status,
      estimatedCostUsd: 0,
      confirmedCostUsd: prediction.confirmedCostUsd,
      predictTimeSec: prediction.predictTimeSec,
      storageBytesDelta: 0,
    });

    if (prediction.status === 'failed') {
      await sendTelegramFailureNotification(env, {
        id: jobId,
        modelDisplayName: String(row.model_display_name),
        errorMessage: prediction.error,
      }).catch(() => {});
    }

    return getJobById(env.DB, jobId);
  }

  // Succeeded -> ingest outputs into private R2 before Replicate's 1-hour expiry
  const storedAssets: Array<{
    id: string;
    r2Key: string;
    mediaType: MediaType;
    mimeType: string;
    originalFilename: string;
    fileSizeBytes: number;
    title: string;
  }> = [];

  const existingAssets = await env.DB.prepare(
    'SELECT id FROM media_assets WHERE job_id = ? AND asset_kind = ? AND is_deleted = 0',
  )
    .bind(jobId, 'generated')
    .all<{ id: string }>();

  let totalBytesStored = 0;

  if ((existingAssets.results?.length ?? 0) === 0) {
    const urls = prediction.outputUrls;
    const monthFolder = now.slice(0, 7);
    const promptSnippet = String(row.prompt || row.model_display_name || 'Creation')
      .trim()
      .slice(0, 72);

    for (let idx = 0; idx < urls.length; idx++) {
      const outputUrl = urls[idx];
      let bytes: Uint8Array;
      let mimeType: string;

      if (outputUrl.startsWith('mock://')) {
        // Generate valid visual PNG for Demo Mode
        bytes = generateDemoPngBytes(`${jobId}-${idx}-${promptSnippet}`, 512, 512);
        mimeType = 'image/png';
      } else {
        if (!isAllowedReplicateMediaUrl(outputUrl)) {
          throw new Error(`Blocked unexpected output host: ${outputUrl}`);
        }
        const headers: Record<string, string> = {};
        if (env.REPLICATE_API_TOKEN) {
          headers.Authorization = `Bearer ${env.REPLICATE_API_TOKEN}`;
        }
        const res = await fetch(outputUrl, { headers });
        if (!res.ok) {
          throw new Error(`Failed to fetch Replicate output (${res.status})`);
        }
        bytes = new Uint8Array(await res.arrayBuffer());
        const headerMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        mimeType = detectMagicMime(bytes) || headerMime || 'application/octet-stream';
      }

      const mediaType = inferMediaTypeFromMime(mimeType, studioType);
      const ext = extensionFromMime(mimeType);
      const assetId = crypto.randomUUID();
      const r2Key = `generated/${monthFolder}/${jobId}/${idx}.${ext}`;
      const sha256 = await sha256Hex(bytes);
      const title = urls.length > 1 ? `${promptSnippet} (#${idx + 1})` : promptSnippet;
      const originalFilename = `kraken_${jobId.slice(0, 8)}_${idx + 1}.${ext}`;

      await env.MEDIA_BUCKET.put(r2Key, bytes, {
        httpMetadata: {
          contentType: mimeType,
          cacheControl: 'private, max-age=31536000, immutable',
        },
        customMetadata: {
          jobId,
          assetId,
          model: String(row.model_identifier),
        },
      });

      totalBytesStored += bytes.byteLength;

      await env.DB.prepare(
        `INSERT INTO media_assets (
          id, job_id, r2_key, asset_kind, media_type, title, original_filename,
          mime_type, file_size_bytes, sha256, is_favorite, is_deleted, created_at, updated_at
        ) VALUES (?, ?, ?, 'generated', ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      )
        .bind(
          assetId,
          jobId,
          r2Key,
          mediaType,
          title,
          originalFilename,
          mimeType,
          bytes.byteLength,
          sha256,
          now,
          now,
        )
        .run();

      await env.DB.prepare(
        `INSERT INTO generation_outputs (
          id, job_id, media_asset_id, output_index, media_type, seed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          crypto.randomUUID(),
          jobId,
          assetId,
          idx,
          mediaType,
          prediction.seed,
          now,
        )
        .run();

      storedAssets.push({
        id: assetId,
        r2Key,
        mediaType,
        mimeType,
        originalFilename,
        fileSizeBytes: bytes.byteLength,
        title,
      });
    }
  }

  await env.DB.prepare(
    `UPDATE generation_jobs
     SET status = 'succeeded',
         output_urls_json = ?,
         logs = COALESCE(?, logs),
         seed = COALESCE(?, seed),
         predict_time_sec = COALESCE(?, predict_time_sec),
         total_time_sec = COALESCE(?, total_time_sec),
         confirmed_cost_usd = COALESCE(?, confirmed_cost_usd),
         completed_at = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      JSON.stringify(prediction.outputUrls),
      prediction.logs,
      prediction.seed,
      prediction.predictTimeSec,
      prediction.totalTimeSec,
      prediction.confirmedCostUsd,
      now,
      now,
      jobId,
    )
    .run();

  await recordUsageEntry(env.DB, {
    jobId,
    modelId: row.model_id ? String(row.model_id) : null,
    modelIdentifier: String(row.model_identifier),
    studioType,
    status: 'succeeded',
    estimatedCostUsd: typeof row.estimated_cost_usd === 'number' ? row.estimated_cost_usd : null,
    confirmedCostUsd: prediction.confirmedCostUsd,
    predictTimeSec: prediction.predictTimeSec,
    storageBytesDelta: totalBytesStored,
  });

  // Trigger automatic Telegram delivery — isolated so Telegram errors NEVER fail the succeeded job
  if (storedAssets.length > 0) {
    await deliverJobMediaToTelegram(env, {
      job: {
        id: jobId,
        modelDisplayName: String(row.model_display_name),
        prompt: String(row.prompt ?? ''),
        completedAt: now,
        seed: prediction.seed ?? (typeof row.seed === 'number' ? row.seed : null),
        estimatedCostUsd:
          typeof row.estimated_cost_usd === 'number' ? row.estimated_cost_usd : null,
        confirmedCostUsd: prediction.confirmedCostUsd,
        sendToTelegram: Boolean(row.send_to_telegram),
        studioType,
      },
      assets: storedAssets,
      triggerType: 'auto',
    }).catch(() => {});
  }

  return getJobById(env.DB, jobId);
}

export async function pollGenerationJob(env: Env, jobId: string): Promise<GenerationJob | null> {
  const row = await env.DB.prepare('SELECT * FROM generation_jobs WHERE id = ?')
    .bind(jobId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const status = String(row.status) as JobStatus;
  if (TERMINAL_STATUSES.has(status) || !row.provider_prediction_id) {
    return getJobById(env.DB, jobId);
  }

  if (Boolean(row.is_mock)) {
    // If waitUntil hasn't completed yet during manual poll, let it finish cleanly
    const ageMs = Date.now() - Date.parse(String(row.created_at));
    if (ageMs < 1500) {
      return getJobById(env.DB, jobId);
    }
    const inputParams = safeJsonParse<Record<string, unknown>>(
      String(row.input_params_json ?? '{}'),
      {},
    );
    const count =
      typeof inputParams.num_outputs === 'number'
        ? Math.max(1, Math.min(4, Math.trunc(inputParams.num_outputs)))
        : 1;
    const mockUrls = Array.from(
      { length: count },
      (_, i) => `mock://generated/${String(row.provider_prediction_id)}/${i}.png`,
    );
    return syncPredictionResult(env, jobId, {
      id: String(row.provider_prediction_id),
      status: 'succeeded',
      outputUrls: mockUrls,
      error: null,
      logs: '[DEMO MODE] Completed via polling fallback.',
      predictTimeSec: 1.8,
      totalTimeSec: 2.2,
      seed: typeof row.seed === 'number' ? row.seed : Math.floor(Math.random() * 9999999),
      confirmedCostUsd: null,
      raw: { mock: true },
    });
  }

  const provider = getMediaProvider(env, String(row.provider || 'replicate'));
  const latest = await provider.getPrediction(String(row.provider_prediction_id));
  return syncPredictionResult(env, jobId, latest);
}

export async function cancelGenerationJob(env: Env, jobId: string): Promise<GenerationJob | null> {
  const row = await env.DB.prepare('SELECT * FROM generation_jobs WHERE id = ?')
    .bind(jobId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const status = String(row.status) as JobStatus;
  if (TERMINAL_STATUSES.has(status)) {
    return getJobById(env.DB, jobId);
  }

  if (row.provider_prediction_id && !Boolean(row.is_mock)) {
    const provider = getMediaProvider(env, String(row.provider || 'replicate'));
    await provider.cancelPrediction(String(row.provider_prediction_id)).catch(() => {});
  }

  return syncPredictionResult(env, jobId, {
    id: String(row.provider_prediction_id || jobId),
    status: 'canceled',
    outputUrls: [],
    error: 'Canceled by user.',
    logs: null,
    predictTimeSec: null,
    totalTimeSec: null,
    seed: null,
    confirmedCostUsd: null,
    raw: {},
  });
}
