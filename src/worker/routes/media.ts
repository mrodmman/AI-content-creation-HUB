import { Hono } from 'hono';
import { z } from 'zod';
import type { Collection, MediaAsset, MediaType, StudioType } from '../../shared/types';
import {
  checkRateLimit,
  safeJsonParse,
  sanitizeFilename,
  sha256Hex,
  validateUploadedFile,
} from '../lib/security';
import { deliverJobMediaToTelegram } from '../services/telegram';
import type { AppEnv } from '../types';

export const mediaRoutes = new Hono<AppEnv>();
export const galleryRoutes = new Hono<AppEnv>();
export const collectionRoutes = new Hono<AppEnv>();

const updateAssetSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  isFavorite: z.boolean().optional(),
});

const bulkActionSchema = z.object({
  action: z.enum(['delete', 'favorite', 'unfavorite', 'add-to-collection', 'send-telegram']),
  assetIds: z.array(z.string().min(1)).min(1).max(100),
  collectionId: z.string().optional(),
});

const collectionSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(400).optional(),
});

// Upload authorized reference image / mask / character reference into private R2
mediaRoutes.post('/upload', async (c) => {
  const user = c.get('user');
  const rl = await checkRateLimit(c.env.DB, `upload:${user.sub}`, 40, 60_000);
  if (!rl.allowed) {
    return c.json({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }, 429);
  }

  const form = await c.req.formData().catch(() => null);
  if (!form) {
    return c.json({ error: 'Expected multipart/form-data upload.' }, 400);
  }

  const file = form.get('file');
  if (!file || typeof file === 'string') {
    return c.json({ error: 'Missing file field in upload.' }, 400);
  }

  const kindRaw = String(form.get('assetKind') || 'reference');
  const assetKind = ['reference', 'character_reference', 'mask'].includes(kindRaw)
    ? (kindRaw as 'reference' | 'character_reference' | 'mask')
    : 'reference';
  const titleInput = String(form.get('title') || '').trim();

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateUploadedFile(bytes, file.type || '', file.name || 'upload');
  if (!validation.ok) {
    return c.json({ error: validation.error }, 400);
  }

  const assetId = crypto.randomUUID();
  const safeName = sanitizeFilename(file.name || `upload.${validation.extension}`);
  const month = new Date().toISOString().slice(0, 7);
  const r2Key = `uploads/${assetKind}/${month}/${assetId}.${validation.extension}`;
  const hash = await sha256Hex(bytes);
  const now = new Date().toISOString();

  await c.env.MEDIA_BUCKET.put(r2Key, bytes, {
    httpMetadata: {
      contentType: validation.mimeType,
      cacheControl: 'private, max-age=31536000, immutable',
    },
    customMetadata: {
      assetId,
      assetKind,
      uploadedBy: user.email,
    },
  });

  await c.env.DB.prepare(
    `INSERT INTO media_assets (
      id, job_id, r2_key, asset_kind, media_type, title, original_filename,
      mime_type, file_size_bytes, sha256, is_favorite, is_deleted, created_at, updated_at
    ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
  )
    .bind(
      assetId,
      r2Key,
      assetKind,
      validation.mediaType,
      titleInput || safeName,
      safeName,
      validation.mimeType,
      bytes.byteLength,
      hash,
      now,
      now,
    )
    .run();

  const asset: MediaAsset = {
    id: assetId,
    jobId: null,
    r2Key,
    thumbnailR2Key: null,
    assetKind,
    mediaType: validation.mediaType,
    title: titleInput || safeName,
    originalFilename: safeName,
    mimeType: validation.mimeType,
    fileSizeBytes: bytes.byteLength,
    width: null,
    height: null,
    durationSec: null,
    sha256: hash,
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
    url: `/api/media/${encodeURIComponent(assetId)}`,
  };

  return c.json({ asset }, 201);
});

// Serve private R2 media strictly through authenticated Worker route (supports download & video range)
mediaRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const download = c.req.query('download') === 'true';

  const row = await c.env.DB.prepare(
    'SELECT id, r2_key, mime_type, original_filename, file_size_bytes FROM media_assets WHERE id = ? AND is_deleted = 0',
  )
    .bind(id)
    .first<{
      id: string;
      r2_key: string;
      mime_type: string;
      original_filename: string;
      file_size_bytes: number;
    }>();

  if (!row) {
    return c.json({ error: 'Media asset not found.' }, 404);
  }

  const obj = await c.env.MEDIA_BUCKET.get(row.r2_key);
  if (!obj) {
    return c.json({ error: 'Stored media file not found in private bucket.' }, 404);
  }

  const headers = new Headers();
  headers.set('Content-Type', row.mime_type || 'application/octet-stream');
  headers.set('Cache-Control', 'private, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Length', String(obj.size));
  if (download) {
    headers.set(
      'Content-Disposition',
      `attachment; filename="${sanitizeFilename(row.original_filename || `${row.id}`)}"`,
    );
  }

  return new Response(obj.body, {
    status: 200,
    headers,
  });
});

// Gallery listing with search, model, date, media type, favorite, and collection filters
galleryRoutes.get('/', async (c) => {
  const q = (c.req.query('q') || '').trim();
  const mediaType = c.req.query('mediaType');
  const modelId = c.req.query('modelId');
  const collectionId = c.req.query('collectionId');
  const favoriteOnly = c.req.query('favoriteOnly') === 'true';
  const assetKind = c.req.query('assetKind') || 'generated';
  const dateFrom = c.req.query('dateFrom');
  const dateTo = c.req.query('dateTo');
  const limit = Math.min(Math.max(Number.parseInt(c.req.query('limit') || '60', 10) || 60, 1), 150);
  const offset = Math.max(Number.parseInt(c.req.query('offset') || '0', 10) || 0, 0);

  const conditions: string[] = ['ma.is_deleted = 0'];
  const binds: unknown[] = [];

  if (assetKind !== 'all') {
    conditions.push('ma.asset_kind = ?');
    binds.push(assetKind);
  }
  if (mediaType && mediaType !== 'all') {
    conditions.push('ma.media_type = ?');
    binds.push(mediaType);
  }
  if (favoriteOnly) {
    conditions.push('ma.is_favorite = 1');
  }
  if (modelId && modelId !== 'all') {
    conditions.push('gj.model_id = ?');
    binds.push(modelId);
  }
  if (dateFrom) {
    conditions.push('ma.created_at >= ?');
    binds.push(`${dateFrom}T00:00:00.000Z`);
  }
  if (dateTo) {
    conditions.push('ma.created_at <= ?');
    binds.push(`${dateTo}T23:59:59.999Z`);
  }
  if (q) {
    conditions.push('(ma.title LIKE ? OR COALESCE(gj.prompt, \'\') LIKE ? OR COALESCE(gj.model_display_name, \'\') LIKE ?)');
    const like = `%${q}%`;
    binds.push(like, like, like);
  }
  if (collectionId && collectionId !== 'all') {
    conditions.push(
      'EXISTS (SELECT 1 FROM collection_items ci WHERE ci.media_asset_id = ma.id AND ci.collection_id = ?)',
    );
    binds.push(collectionId);
  }

  const sql = `
    SELECT
      ma.*,
      gj.model_id AS job_model_id,
      gj.model_display_name AS job_model_display_name,
      gj.model_identifier AS job_model_identifier,
      gj.prompt AS job_prompt,
      gj.studio_type AS job_studio_type,
      gj.input_params_json AS job_input_params_json,
      gj.seed AS job_seed,
      gj.estimated_cost_usd AS job_estimated_cost_usd,
      gj.confirmed_cost_usd AS job_confirmed_cost_usd,
      gj.created_at AS job_created_at
    FROM media_assets ma
    LEFT JOIN generation_jobs gj ON gj.id = ma.job_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY ma.created_at DESC
    LIMIT ? OFFSET ?
  `;

  const { results } = await c.env.DB.prepare(sql)
    .bind(...binds, limit, offset)
    .all<Record<string, unknown>>();

  const rows = results ?? [];
  const assetIds = rows.map((r) => String(r.id));
  const collectionsByAsset = new Map<string, string[]>();

  if (assetIds.length > 0) {
    const placeholders = assetIds.map(() => '?').join(',');
    const ciRes = await c.env.DB.prepare(
      `SELECT media_asset_id, collection_id FROM collection_items WHERE media_asset_id IN (${placeholders})`,
    )
      .bind(...assetIds)
      .all<{ media_asset_id: string; collection_id: string }>();
    for (const ci of ciRes.results ?? []) {
      const list = collectionsByAsset.get(ci.media_asset_id) ?? [];
      list.push(ci.collection_id);
      collectionsByAsset.set(ci.media_asset_id, list);
    }
  }

  const assets: MediaAsset[] = rows.map((r) => ({
    id: String(r.id),
    jobId: r.job_id ? String(r.job_id) : null,
    r2Key: String(r.r2_key),
    thumbnailR2Key: r.thumbnail_r2_key ? String(r.thumbnail_r2_key) : null,
    assetKind: r.asset_kind as MediaAsset['assetKind'],
    mediaType: r.media_type as MediaType,
    title: String(r.title ?? ''),
    originalFilename: String(r.original_filename ?? ''),
    mimeType: String(r.mime_type),
    fileSizeBytes: Number(r.file_size_bytes ?? 0),
    width: typeof r.width === 'number' ? r.width : null,
    height: typeof r.height === 'number' ? r.height : null,
    durationSec: typeof r.duration_sec === 'number' ? r.duration_sec : null,
    sha256: r.sha256 ? String(r.sha256) : null,
    isFavorite: Boolean(r.is_favorite),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    url: `/api/media/${encodeURIComponent(String(r.id))}`,
    collectionIds: collectionsByAsset.get(String(r.id)) ?? [],
    job: r.job_id
      ? {
          id: String(r.job_id),
          modelId: r.job_model_id ? String(r.job_model_id) : null,
          modelDisplayName: String(r.job_model_display_name ?? ''),
          modelIdentifier: String(r.job_model_identifier ?? ''),
          prompt: String(r.job_prompt ?? ''),
          studioType: (r.job_studio_type as StudioType) || 'image',
          inputParams: safeJsonParse<Record<string, unknown>>(
            String(r.job_input_params_json ?? '{}'),
            {},
          ),
          seed: typeof r.job_seed === 'number' ? r.job_seed : null,
          estimatedCostUsd:
            typeof r.job_estimated_cost_usd === 'number' ? r.job_estimated_cost_usd : null,
          confirmedCostUsd:
            typeof r.job_confirmed_cost_usd === 'number' ? r.job_confirmed_cost_usd : null,
          createdAt: String(r.job_created_at ?? r.created_at),
        }
      : undefined,
  }));

  return c.json({ assets });
});

galleryRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = updateAssetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid asset update payload.' }, 400);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE media_assets SET
      title = COALESCE(?, title),
      is_favorite = COALESCE(?, is_favorite),
      updated_at = ?
     WHERE id = ? AND is_deleted = 0`,
  )
    .bind(
      parsed.data.title ?? null,
      parsed.data.isFavorite !== undefined ? (parsed.data.isFavorite ? 1 : 0) : null,
      now,
      id,
    )
    .run();

  return c.json({ ok: true });
});

async function deleteAssetFromStorageAndDb(env: AppEnv['Bindings'], assetId: string): Promise<void> {
  const row = await env.DB.prepare('SELECT id, r2_key, thumbnail_r2_key FROM media_assets WHERE id = ?')
    .bind(assetId)
    .first<{ id: string; r2_key: string; thumbnail_r2_key: string | null }>();
  if (!row) return;

  await env.MEDIA_BUCKET.delete(row.r2_key).catch(() => {});
  if (row.thumbnail_r2_key) {
    await env.MEDIA_BUCKET.delete(row.thumbnail_r2_key).catch(() => {});
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    'UPDATE media_assets SET is_deleted = 1, deleted_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind(now, now, assetId)
    .run();
  await env.DB.prepare('DELETE FROM collection_items WHERE media_asset_id = ?').bind(assetId).run();
}

galleryRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  await deleteAssetFromStorageAndDb(c.env, id);
  return c.json({ deleted: true });
});

galleryRoutes.post('/:id/send-telegram', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    `SELECT ma.*, gj.model_display_name, gj.prompt, gj.completed_at, gj.seed,
            gj.estimated_cost_usd, gj.confirmed_cost_usd, gj.studio_type
     FROM media_assets ma
     LEFT JOIN generation_jobs gj ON gj.id = ma.job_id
     WHERE ma.id = ? AND ma.is_deleted = 0`,
  )
    .bind(id)
    .first<Record<string, unknown>>();

  if (!row) {
    return c.json({ error: 'Asset not found.' }, 404);
  }

  const result = await deliverJobMediaToTelegram(c.env, {
    job: {
      id: row.job_id ? String(row.job_id) : String(row.id),
      modelDisplayName: String(row.model_display_name || 'Studio Asset'),
      prompt: String(row.prompt || ''),
      completedAt: String(row.completed_at || row.created_at),
      seed: typeof row.seed === 'number' ? row.seed : null,
      estimatedCostUsd: typeof row.estimated_cost_usd === 'number' ? row.estimated_cost_usd : null,
      confirmedCostUsd: typeof row.confirmed_cost_usd === 'number' ? row.confirmed_cost_usd : null,
      sendToTelegram: true,
      studioType: String(row.studio_type || 'image'),
    },
    assets: [
      {
        id: String(row.id),
        r2Key: String(row.r2_key),
        mediaType: String(row.media_type),
        mimeType: String(row.mime_type),
        originalFilename: String(row.original_filename),
        fileSizeBytes: Number(row.file_size_bytes ?? 0),
        title: String(row.title ?? ''),
      },
    ],
    triggerType: 'manual',
  });

  return c.json(result, result.ok ? 200 : 502);
});

galleryRoutes.post('/bulk', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = bulkActionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid bulk action payload.' }, 400);
  }

  const { action, assetIds, collectionId } = parsed.data;
  const now = new Date().toISOString();

  if (action === 'delete') {
    for (const id of assetIds) {
      await deleteAssetFromStorageAndDb(c.env, id);
    }
    return c.json({ ok: true, affected: assetIds.length });
  }

  if (action === 'favorite' || action === 'unfavorite') {
    const val = action === 'favorite' ? 1 : 0;
    const placeholders = assetIds.map(() => '?').join(',');
    await c.env.DB.prepare(
      `UPDATE media_assets SET is_favorite = ?, updated_at = ? WHERE id IN (${placeholders})`,
    )
      .bind(val, now, ...assetIds)
      .run();
    return c.json({ ok: true, affected: assetIds.length });
  }

  if (action === 'add-to-collection') {
    if (!collectionId) {
      return c.json({ error: 'collectionId is required.' }, 400);
    }
    for (const assetId of assetIds) {
      await c.env.DB.prepare(
        'INSERT OR IGNORE INTO collection_items (id, collection_id, media_asset_id, added_at) VALUES (?, ?, ?, ?)',
      )
        .bind(crypto.randomUUID(), collectionId, assetId, now)
        .run();
    }
    return c.json({ ok: true, affected: assetIds.length });
  }

  if (action === 'send-telegram') {
    const placeholders = assetIds.map(() => '?').join(',');
    const { results } = await c.env.DB.prepare(
      `SELECT * FROM media_assets WHERE id IN (${placeholders}) AND is_deleted = 0`,
    )
      .bind(...assetIds)
      .all<Record<string, unknown>>();
    const assets = (results ?? []).map((r) => ({
      id: String(r.id),
      r2Key: String(r.r2_key),
      mediaType: String(r.media_type),
      mimeType: String(r.mime_type),
      originalFilename: String(r.original_filename),
      fileSizeBytes: Number(r.file_size_bytes ?? 0),
      title: String(r.title ?? ''),
    }));

    const result = await deliverJobMediaToTelegram(c.env, {
      job: {
        id: `batch-${Date.now()}`,
        modelDisplayName: `Gallery Batch (${assets.length} items)`,
        prompt: '',
        completedAt: now,
        seed: null,
        estimatedCostUsd: null,
        confirmedCostUsd: null,
        sendToTelegram: true,
        studioType: 'image',
      },
      assets: assets.slice(0, 10),
      triggerType: 'manual',
    });
    return c.json(result, result.ok ? 200 : 502);
  }

  return c.json({ error: 'Unsupported bulk action.' }, 400);
});

// Collections CRUD
collectionRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.*,
       (SELECT COUNT(*) FROM collection_items ci
        JOIN media_assets ma ON ma.id = ci.media_asset_id
        WHERE ci.collection_id = c.id AND ma.is_deleted = 0) AS item_count,
       COALESCE(
         c.cover_asset_id,
         (SELECT ci.media_asset_id FROM collection_items ci
          JOIN media_assets ma ON ma.id = ci.media_asset_id
          WHERE ci.collection_id = c.id AND ma.is_deleted = 0
          ORDER BY ci.added_at DESC LIMIT 1)
       ) AS resolved_cover_id
     FROM collections c
     ORDER BY c.created_at DESC`,
  ).all<Record<string, unknown>>();

  const collections: Collection[] = (results ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    coverAssetId: r.resolved_cover_id ? String(r.resolved_cover_id) : null,
    coverUrl: r.resolved_cover_id
      ? `/api/media/${encodeURIComponent(String(r.resolved_cover_id))}`
      : null,
    itemCount: Number(r.item_count ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  return c.json({ collections });
});

collectionRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = collectionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid collection payload.' }, 400);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await c.env.DB.prepare(
      'INSERT INTO collections (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(id, parsed.data.name.trim(), parsed.data.description?.trim() ?? '', now, now)
      .run();
  } catch {
    return c.json({ error: 'A collection with that name already exists.' }, 409);
  }

  return c.json(
    {
      collection: {
        id,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() ?? '',
        coverAssetId: null,
        coverUrl: null,
        itemCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    },
    201,
  );
});

collectionRoutes.post('/:id/items', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { assetId?: string } | null;
  if (!body?.assetId) {
    return c.json({ error: 'assetId is required.' }, 400);
  }

  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO collection_items (id, collection_id, media_asset_id, added_at) VALUES (?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), id, body.assetId, new Date().toISOString())
    .run();

  return c.json({ ok: true });
});

collectionRoutes.delete('/:id/items/:assetId', async (c) => {
  const id = c.req.param('id');
  const assetId = c.req.param('assetId');
  await c.env.DB.prepare(
    'DELETE FROM collection_items WHERE collection_id = ? AND media_asset_id = ?',
  )
    .bind(id, assetId)
    .run();
  return c.json({ ok: true });
});

collectionRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM collections WHERE id = ?').bind(id).run();
  return c.json({ deleted: true });
});
