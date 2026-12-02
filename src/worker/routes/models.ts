import { Hono } from 'hono';
import { z } from 'zod';
import {
  extractDefaultParamsFromSchema,
  inferModelCategory,
  parseReplicateModelIdentifier,
} from '../../shared/schemaParser';
import type { ModelCategory, ModelPreset, ModelVersionRecord, StudioModel } from '../../shared/types';
import { checkRateLimit, redactSecrets, safeJsonParse } from '../lib/security';
import { getMediaProvider } from '../providers';
import type { AppEnv } from '../types';

export const modelRoutes = new Hono<AppEnv>();

const CATEGORY_ENUM = z.enum([
  'text-to-image',
  'image-to-image',
  'image-editing',
  'text-to-video',
  'image-to-video',
  'upscaling',
  'audio',
  'other',
]);

const importModelSchema = z.object({
  source: z.string().min(3).max(400),
  displayName: z.string().max(120).optional(),
  category: CATEGORY_ENUM.optional(),
  estimatedCostUsd: z.number().min(0).max(1000).nullable().optional(),
  pricingUnit: z.string().max(40).optional(),
});

const updateModelSchema = z.object({
  displayName: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  category: CATEGORY_ENUM.optional(),
  defaultParams: z.record(z.unknown()).optional(),
  lastUsedParams: z.record(z.unknown()).optional(),
  estimatedCostUsd: z.number().min(0).max(1000).nullable().optional(),
  pricingUnit: z.string().max(40).optional(),
  isFavorite: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  currentVersionId: z.string().max(128).nullable().optional(),
});

const createPresetSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  params: z.record(z.unknown()),
  isDefault: z.boolean().optional(),
});

function mapModelRow(row: Record<string, unknown>): StudioModel {
  return {
    id: String(row.id),
    displayName: String(row.display_name),
    owner: String(row.owner),
    name: String(row.name),
    identifier: String(row.identifier),
    currentVersionId: row.current_version_id ? String(row.current_version_id) : null,
    provider: String(row.provider ?? 'replicate'),
    description: String(row.description ?? ''),
    category: (row.category as ModelCategory) || 'text-to-image',
    inputSchema: safeJsonParse<Record<string, unknown>>(String(row.input_schema_json ?? '{}'), {}),
    outputSchema: safeJsonParse<Record<string, unknown>>(String(row.output_schema_json ?? '{}'), {}),
    defaultParams: safeJsonParse<Record<string, unknown>>(
      String(row.default_params_json ?? '{}'),
      {},
    ),
    lastUsedParams: safeJsonParse<Record<string, unknown>>(
      String(row.last_used_params_json ?? '{}'),
      {},
    ),
    estimatedCostUsd: typeof row.estimated_cost_usd === 'number' ? row.estimated_cost_usd : null,
    pricingUnit: String(row.pricing_unit ?? 'per_run'),
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
    isOfficial: Boolean(row.is_official),
    isFavorite: Boolean(row.is_favorite),
    isEnabled: Boolean(row.is_enabled),
    isMock: Boolean(row.is_mock),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
  };
}

modelRoutes.get('/', async (c) => {
  const category = c.req.query('category');
  const enabledOnly = c.req.query('enabledOnly') === 'true';
  const conditions: string[] = [];
  const binds: unknown[] = [];

  if (category && category !== 'all') {
    conditions.push('category = ?');
    binds.push(category);
  }
  if (enabledOnly) {
    conditions.push('is_enabled = 1');
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM models ${where} ORDER BY is_favorite DESC, COALESCE(last_used_at, created_at) DESC`,
  )
    .bind(...binds)
    .all<Record<string, unknown>>();

  return c.json({
    models: (results ?? []).map(mapModelRow),
  });
});

modelRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) {
    return c.json({ error: 'Model not found.' }, 404);
  }
  return c.json({ model: mapModelRow(row) });
});

modelRoutes.post('/import', async (c) => {
  const user = c.get('user');
  const rl = await checkRateLimit(c.env.DB, `import-model:${user.sub}`, 20, 60_000);
  if (!rl.allowed) {
    return c.json({ error: `Rate limit exceeded. Retry in ${rl.retryAfterSec}s.` }, 429);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = importModelSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid import payload.', details: parsed.error.flatten() }, 400);
  }

  const modelRef = parseReplicateModelIdentifier(parsed.data.source);
  if (!modelRef) {
    return c.json(
      {
        error:
          'Enter a valid Replicate URL (https://replicate.com/owner/model) or identifier (owner/model or owner/model:version).',
      },
      400,
    );
  }

  try {
    const provider = getMediaProvider(c.env, 'replicate');
    const meta = await provider.fetchModelMetadata(
      modelRef.owner,
      modelRef.name,
      modelRef.version,
    );

    const category =
      parsed.data.category ??
      inferModelCategory(meta.identifier, meta.description, meta.inputSchema);
    const defaultParams = extractDefaultParamsFromSchema(meta.inputSchema);
    const modelId = crypto.randomUUID();
    const versionRowId = crypto.randomUUID();
    const now = new Date().toISOString();

    await c.env.DB.prepare(
      `INSERT INTO models (
        id, display_name, owner, name, identifier, current_version_id, provider,
        description, category, input_schema_json, output_schema_json,
        default_params_json, last_used_params_json, estimated_cost_usd, pricing_unit,
        cover_image_url, is_official, is_favorite, is_enabled, is_mock,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`,
    )
      .bind(
        modelId,
        parsed.data.displayName?.trim() || meta.displayName,
        meta.owner,
        meta.name,
        meta.identifier,
        meta.versionHash,
        meta.provider,
        meta.description,
        category,
        JSON.stringify(meta.inputSchema),
        JSON.stringify(meta.outputSchema),
        JSON.stringify(defaultParams),
        JSON.stringify(defaultParams),
        parsed.data.estimatedCostUsd !== undefined
          ? parsed.data.estimatedCostUsd
          : meta.estimatedCostUsd,
        parsed.data.pricingUnit || 'per_run',
        meta.coverImageUrl,
        meta.isOfficial ? 1 : 0,
        meta.isMock ? 1 : 0,
        now,
        now,
      )
      .run();

    if (meta.versionHash) {
      await c.env.DB.prepare(
        `INSERT INTO model_versions (
          id, model_id, version_hash, input_schema_json, output_schema_json,
          cog_version, is_active, fetched_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
        .bind(
          versionRowId,
          modelId,
          meta.versionHash,
          JSON.stringify(meta.inputSchema),
          JSON.stringify(meta.outputSchema),
          meta.cogVersion,
          now,
          now,
        )
        .run();
    }

    const inserted = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
      .bind(modelId)
      .first<Record<string, unknown>>();

    return c.json(
      {
        model: inserted ? mapModelRow(inserted) : null,
        importedFromMock: meta.isMock,
      },
      201,
    );
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error
            ? redactSecrets(err.message)
            : 'Failed to fetch model metadata from Replicate.',
      },
      502,
    );
  }
});

modelRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) {
    return c.json({ error: 'Model not found.' }, 404);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateModelSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid model update payload.', details: parsed.error.flatten() }, 400);
  }

  const d = parsed.data;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE models SET
      display_name = COALESCE(?, display_name),
      description = COALESCE(?, description),
      category = COALESCE(?, category),
      default_params_json = COALESCE(?, default_params_json),
      last_used_params_json = COALESCE(?, last_used_params_json),
      estimated_cost_usd = CASE WHEN ? = 1 THEN ? ELSE estimated_cost_usd END,
      pricing_unit = COALESCE(?, pricing_unit),
      is_favorite = COALESCE(?, is_favorite),
      is_enabled = COALESCE(?, is_enabled),
      current_version_id = CASE WHEN ? = 1 THEN ? ELSE current_version_id END,
      updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      d.displayName ?? null,
      d.description ?? null,
      d.category ?? null,
      d.defaultParams ? JSON.stringify(d.defaultParams) : null,
      d.lastUsedParams ? JSON.stringify(d.lastUsedParams) : null,
      d.estimatedCostUsd !== undefined ? 1 : 0,
      d.estimatedCostUsd ?? null,
      d.pricingUnit ?? null,
      d.isFavorite !== undefined ? (d.isFavorite ? 1 : 0) : null,
      d.isEnabled !== undefined ? (d.isEnabled ? 1 : 0) : null,
      d.currentVersionId !== undefined ? 1 : 0,
      d.currentVersionId ?? null,
      now,
      id,
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  return c.json({ model: updated ? mapModelRow(updated) : null });
});

modelRoutes.post('/:id/duplicate', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) {
    return c.json({ error: 'Model not found.' }, 404);
  }

  const newId = crypto.randomUUID();
  const now = new Date().toISOString();
  const copyName = `${String(row.display_name)} (Copy)`;

  await c.env.DB.prepare(
    `INSERT INTO models (
      id, display_name, owner, name, identifier, current_version_id, provider,
      description, category, input_schema_json, output_schema_json,
      default_params_json, last_used_params_json, estimated_cost_usd, pricing_unit,
      cover_image_url, is_official, is_favorite, is_enabled, is_mock,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
  )
    .bind(
      newId,
      copyName,
      row.owner,
      row.name,
      row.identifier,
      row.current_version_id,
      row.provider,
      row.description,
      row.category,
      row.input_schema_json,
      row.output_schema_json,
      row.default_params_json,
      row.last_used_params_json,
      row.estimated_cost_usd,
      row.pricing_unit,
      row.cover_image_url,
      row.is_official,
      row.is_enabled,
      row.is_mock,
      now,
      now,
    )
    .run();

  const inserted = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(newId)
    .first<Record<string, unknown>>();
  return c.json({ model: inserted ? mapModelRow(inserted) : null }, 201);
});

/**
 * Manually refresh a model's latest version & schema from Replicate.
 * Preserves existing user-configured defaultParams & lastUsedParams without silently overwriting them!
 */
modelRoutes.post('/:id/refresh-version', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) {
    return c.json({ error: 'Model not found.' }, 404);
  }

  const body = (await c.req.json().catch(() => ({}))) as { applyVersion?: boolean };
  const applyVersion = body.applyVersion !== false;

  try {
    const provider = getMediaProvider(c.env, String(row.provider || 'replicate'));
    const meta = await provider.fetchModelMetadata(String(row.owner), String(row.name));
    const now = new Date().toISOString();
    const versionChanged = meta.versionHash !== (row.current_version_id || null);

    // Record version snapshot in model_versions
    if (meta.versionHash) {
      if (applyVersion) {
        await c.env.DB.prepare('UPDATE model_versions SET is_active = 0 WHERE model_id = ?')
          .bind(id)
          .run();
      }
      await c.env.DB.prepare(
        `INSERT INTO model_versions (
          id, model_id, version_hash, input_schema_json, output_schema_json,
          cog_version, is_active, fetched_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          crypto.randomUUID(),
          id,
          meta.versionHash,
          JSON.stringify(meta.inputSchema),
          JSON.stringify(meta.outputSchema),
          meta.cogVersion,
          applyVersion ? 1 : 0,
          now,
          now,
        )
        .run();
    }

    if (applyVersion) {
      // Merge only NEW schema defaults without overwriting user's saved default_params
      const existingDefaults = safeJsonParse<Record<string, unknown>>(
        String(row.default_params_json ?? '{}'),
        {},
      );
      const freshDefaults = extractDefaultParamsFromSchema(meta.inputSchema);
      const mergedDefaults = { ...freshDefaults, ...existingDefaults };

      await c.env.DB.prepare(
        `UPDATE models
         SET current_version_id = ?, input_schema_json = ?, output_schema_json = ?,
             default_params_json = ?, is_official = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind(
          meta.versionHash,
          JSON.stringify(meta.inputSchema),
          JSON.stringify(meta.outputSchema),
          JSON.stringify(mergedDefaults),
          meta.isOfficial ? 1 : 0,
          now,
          id,
        )
        .run();
    }

    const updated = await c.env.DB.prepare('SELECT * FROM models WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();

    return c.json({
      model: updated ? mapModelRow(updated) : null,
      versionChanged,
      previousVersionId: row.current_version_id ? String(row.current_version_id) : null,
      latestVersionId: meta.versionHash,
      preservedSavedConfig: true,
    });
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error
            ? redactSecrets(err.message)
            : 'Failed to refresh model version.',
      },
      502,
    );
  }
});

modelRoutes.get('/:id/versions', async (c) => {
  const id = c.req.param('id');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM model_versions WHERE model_id = ? ORDER BY fetched_at DESC LIMIT 25',
  )
    .bind(id)
    .all<Record<string, unknown>>();

  const versions: ModelVersionRecord[] = (results ?? []).map((r) => ({
    id: String(r.id),
    modelId: String(r.model_id),
    versionHash: String(r.version_hash),
    inputSchema: safeJsonParse<Record<string, unknown>>(String(r.input_schema_json ?? '{}'), {}),
    outputSchema: safeJsonParse<Record<string, unknown>>(String(r.output_schema_json ?? '{}'), {}),
    cogVersion: r.cog_version ? String(r.cog_version) : null,
    isActive: Boolean(r.is_active),
    fetchedAt: String(r.fetched_at),
    createdAt: String(r.created_at),
  }));

  return c.json({ versions });
});

modelRoutes.get('/:id/presets', async (c) => {
  const id = c.req.param('id');
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM model_presets WHERE model_id = ? ORDER BY is_default DESC, created_at DESC',
  )
    .bind(id)
    .all<Record<string, unknown>>();

  const presets: ModelPreset[] = (results ?? []).map((r) => ({
    id: String(r.id),
    modelId: String(r.model_id),
    name: String(r.name),
    description: String(r.description ?? ''),
    params: safeJsonParse<Record<string, unknown>>(String(r.params_json ?? '{}'), {}),
    isDefault: Boolean(r.is_default),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  return c.json({ presets });
});

modelRoutes.post('/:id/presets', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = createPresetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid preset payload.', details: parsed.error.flatten() }, 400);
  }

  const presetId = crypto.randomUUID();
  const now = new Date().toISOString();

  if (parsed.data.isDefault) {
    await c.env.DB.prepare('UPDATE model_presets SET is_default = 0 WHERE model_id = ?')
      .bind(id)
      .run();
  }

  await c.env.DB.prepare(
    `INSERT INTO model_presets (id, model_id, name, description, params_json, is_default, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      presetId,
      id,
      parsed.data.name,
      parsed.data.description ?? '',
      JSON.stringify(parsed.data.params),
      parsed.data.isDefault ? 1 : 0,
      now,
      now,
    )
    .run();

  return c.json(
    {
      preset: {
        id: presetId,
        modelId: id,
        name: parsed.data.name,
        description: parsed.data.description ?? '',
        params: parsed.data.params,
        isDefault: Boolean(parsed.data.isDefault),
        createdAt: now,
        updatedAt: now,
      },
    },
    201,
  );
});

modelRoutes.delete('/:id/presets/:presetId', async (c) => {
  const id = c.req.param('id');
  const presetId = c.req.param('presetId');
  await c.env.DB.prepare('DELETE FROM model_presets WHERE id = ? AND model_id = ?')
    .bind(presetId, id)
    .run();
  return c.json({ deleted: true });
});

modelRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM models WHERE id = ?').bind(id).run();
  return c.json({ deleted: true });
});
