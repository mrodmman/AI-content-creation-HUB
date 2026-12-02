import { Hono } from 'hono';
import { z } from 'zod';
import type { CharacterProfile, SavedPrompt } from '../../shared/types';
import { safeJsonParse } from '../lib/security';
import type { AppEnv } from '../types';

export const promptRoutes = new Hono<AppEnv>();
export const characterRoutes = new Hono<AppEnv>();

const promptSchema = z.object({
  name: z.string().min(1).max(140),
  promptText: z.string().min(1).max(8000),
  negativePrompt: z.string().max(4000).optional(),
  category: z.string().min(1).max(60).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  preferredModelId: z.string().nullable().optional(),
  characterProfileId: z.string().nullable().optional(),
  savedParams: z.record(z.unknown()).optional(),
  isFavorite: z.boolean().optional(),
});

const characterSchema = z.object({
  name: z.string().min(1).max(140),
  description: z.string().max(2000).optional(),
  preferredModelId: z.string().nullable().optional(),
  triggerWord: z.string().max(120).optional(),
  defaultParams: z.record(z.unknown()).optional(),
  appearanceNotes: z.string().max(3000).optional(),
  clothingStyleNotes: z.string().max(3000).optional(),
  tattooNotes: z.string().max(2000).optional(),
  voiceNotes: z.string().max(2000).optional(),
  isRealPerson: z.boolean().optional(),
  consentConfirmed: z.boolean().optional(),
  consentNotes: z.string().max(1000).optional(),
});

function mapPromptRow(r: Record<string, unknown>): SavedPrompt {
  return {
    id: String(r.id),
    name: String(r.name),
    promptText: String(r.prompt_text),
    negativePrompt: String(r.negative_prompt ?? ''),
    category: String(r.category ?? 'General'),
    tags: safeJsonParse<string[]>(String(r.tags_json ?? '[]'), []),
    preferredModelId: r.preferred_model_id ? String(r.preferred_model_id) : null,
    characterProfileId: r.character_profile_id ? String(r.character_profile_id) : null,
    savedParams: safeJsonParse<Record<string, unknown>>(String(r.saved_params_json ?? '{}'), {}),
    isFavorite: Boolean(r.is_favorite),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

// Prompt Library CRUD
promptRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM saved_prompts ORDER BY is_favorite DESC, updated_at DESC',
  ).all<Record<string, unknown>>();
  return c.json({ prompts: (results ?? []).map(mapPromptRow) });
});

promptRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = promptSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid prompt payload.', details: parsed.error.flatten() }, 400);
  }

  const d = parsed.data;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO saved_prompts (
      id, name, prompt_text, negative_prompt, category, tags_json,
      preferred_model_id, character_profile_id, saved_params_json,
      is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      d.name.trim(),
      d.promptText.trim(),
      d.negativePrompt?.trim() ?? '',
      d.category?.trim() || 'General',
      JSON.stringify(d.tags ?? []),
      d.preferredModelId ?? null,
      d.characterProfileId ?? null,
      JSON.stringify(d.savedParams ?? {}),
      d.isFavorite ? 1 : 0,
      now,
      now,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM saved_prompts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  return c.json({ prompt: row ? mapPromptRow(row) : null }, 201);
});

promptRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = promptSchema.partial().safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid prompt update payload.' }, 400);
  }

  const d = parsed.data;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE saved_prompts SET
      name = COALESCE(?, name),
      prompt_text = COALESCE(?, prompt_text),
      negative_prompt = COALESCE(?, negative_prompt),
      category = COALESCE(?, category),
      tags_json = COALESCE(?, tags_json),
      preferred_model_id = CASE WHEN ? = 1 THEN ? ELSE preferred_model_id END,
      character_profile_id = CASE WHEN ? = 1 THEN ? ELSE character_profile_id END,
      saved_params_json = COALESCE(?, saved_params_json),
      is_favorite = COALESCE(?, is_favorite),
      updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      d.name?.trim() ?? null,
      d.promptText?.trim() ?? null,
      d.negativePrompt ?? null,
      d.category?.trim() ?? null,
      d.tags ? JSON.stringify(d.tags) : null,
      d.preferredModelId !== undefined ? 1 : 0,
      d.preferredModelId ?? null,
      d.characterProfileId !== undefined ? 1 : 0,
      d.characterProfileId ?? null,
      d.savedParams ? JSON.stringify(d.savedParams) : null,
      d.isFavorite !== undefined ? (d.isFavorite ? 1 : 0) : null,
      now,
      id,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM saved_prompts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'Prompt not found.' }, 404);
  return c.json({ prompt: mapPromptRow(row) });
});

promptRoutes.post('/:id/duplicate', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM saved_prompts WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) return c.json({ error: 'Prompt not found.' }, 404);

  const newId = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO saved_prompts (
      id, name, prompt_text, negative_prompt, category, tags_json,
      preferred_model_id, character_profile_id, saved_params_json,
      is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  )
    .bind(
      newId,
      `${String(row.name)} (Copy)`,
      row.prompt_text,
      row.negative_prompt,
      row.category,
      row.tags_json,
      row.preferred_model_id,
      row.character_profile_id,
      row.saved_params_json,
      now,
      now,
    )
    .run();

  const inserted = await c.env.DB.prepare('SELECT * FROM saved_prompts WHERE id = ?')
    .bind(newId)
    .first<Record<string, unknown>>();
  return c.json({ prompt: inserted ? mapPromptRow(inserted) : null }, 201);
});

promptRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM saved_prompts WHERE id = ?').bind(id).run();
  return c.json({ deleted: true });
});

// Character Profiles CRUD + Reference Images
async function hydrateCharacters(
  db: D1Database,
  rows: Record<string, unknown>[],
): Promise<CharacterProfile[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => String(r.id));
  const placeholders = ids.map(() => '?').join(',');

  const refsRes = await db
    .prepare(
      `SELECT cr.*, ma.mime_type, ma.title
       FROM character_references cr
       JOIN media_assets ma ON ma.id = cr.media_asset_id
       WHERE cr.character_profile_id IN (${placeholders}) AND ma.is_deleted = 0
       ORDER BY cr.sort_order ASC, cr.created_at ASC`,
    )
    .bind(...ids)
    .all<Record<string, unknown>>();

  const refsByChar = new Map<string, CharacterProfile['references']>();
  for (const ref of refsRes.results ?? []) {
    const cid = String(ref.character_profile_id);
    const list = refsByChar.get(cid) ?? [];
    list.push({
      id: String(ref.id),
      mediaAssetId: String(ref.media_asset_id),
      label: String(ref.label ?? ''),
      sortOrder: Number(ref.sort_order ?? 0),
      url: `/api/media/${encodeURIComponent(String(ref.media_asset_id))}`,
      mimeType: String(ref.mime_type ?? 'image/png'),
      title: String(ref.title ?? ''),
    });
    refsByChar.set(cid, list);
  }

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    preferredModelId: r.preferred_model_id ? String(r.preferred_model_id) : null,
    triggerWord: String(r.trigger_word ?? ''),
    defaultParams: safeJsonParse<Record<string, unknown>>(String(r.default_params_json ?? '{}'), {}),
    appearanceNotes: String(r.appearance_notes ?? ''),
    clothingStyleNotes: String(r.clothing_style_notes ?? ''),
    tattooNotes: String(r.tattoo_notes ?? ''),
    voiceNotes: String(r.voice_notes ?? ''),
    isRealPerson: Boolean(r.is_real_person),
    consentConfirmed: Boolean(r.consent_confirmed),
    consentNotes: String(r.consent_notes ?? ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    references: refsByChar.get(String(r.id)) ?? [],
  }));
}

characterRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM character_profiles ORDER BY updated_at DESC',
  ).all<Record<string, unknown>>();
  return c.json({ characters: await hydrateCharacters(c.env.DB, results ?? []) });
});

characterRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = characterSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid character profile payload.', details: parsed.error.flatten() }, 400);
  }

  const d = parsed.data;
  if (d.isRealPerson && !d.consentConfirmed) {
    return c.json(
      {
        error:
          'Explicit authorization and consent confirmation is required for profiles representing a real person.',
      },
      400,
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO character_profiles (
      id, name, description, preferred_model_id, trigger_word, default_params_json,
      appearance_notes, clothing_style_notes, tattoo_notes, voice_notes,
      is_real_person, consent_confirmed, consent_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      d.name.trim(),
      d.description?.trim() ?? '',
      d.preferredModelId ?? null,
      d.triggerWord?.trim() ?? '',
      JSON.stringify(d.defaultParams ?? {}),
      d.appearanceNotes?.trim() ?? '',
      d.clothingStyleNotes?.trim() ?? '',
      d.tattooNotes?.trim() ?? '',
      d.voiceNotes?.trim() ?? '',
      d.isRealPerson ? 1 : 0,
      d.consentConfirmed ? 1 : 0,
      d.consentNotes?.trim() ?? '',
      now,
      now,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM character_profiles WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  const hydrated = row ? await hydrateCharacters(c.env.DB, [row]) : [];
  return c.json({ character: hydrated[0] ?? null }, 201);
});

characterRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM character_profiles WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  if (!existing) return c.json({ error: 'Character profile not found.' }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = characterSchema.partial().safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid character profile update payload.' }, 400);
  }

  const d = parsed.data;
  const nextIsReal = d.isRealPerson !== undefined ? d.isRealPerson : Boolean(existing.is_real_person);
  const nextConsent =
    d.consentConfirmed !== undefined ? d.consentConfirmed : Boolean(existing.consent_confirmed);

  if (nextIsReal && !nextConsent) {
    return c.json(
      {
        error:
          'Explicit authorization and consent confirmation is required for profiles representing a real person.',
      },
      400,
    );
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE character_profiles SET
      name = COALESCE(?, name),
      description = COALESCE(?, description),
      preferred_model_id = CASE WHEN ? = 1 THEN ? ELSE preferred_model_id END,
      trigger_word = COALESCE(?, trigger_word),
      default_params_json = COALESCE(?, default_params_json),
      appearance_notes = COALESCE(?, appearance_notes),
      clothing_style_notes = COALESCE(?, clothing_style_notes),
      tattoo_notes = COALESCE(?, tattoo_notes),
      voice_notes = COALESCE(?, voice_notes),
      is_real_person = ?,
      consent_confirmed = ?,
      consent_notes = COALESCE(?, consent_notes),
      updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      d.name?.trim() ?? null,
      d.description ?? null,
      d.preferredModelId !== undefined ? 1 : 0,
      d.preferredModelId ?? null,
      d.triggerWord ?? null,
      d.defaultParams ? JSON.stringify(d.defaultParams) : null,
      d.appearanceNotes ?? null,
      d.clothingStyleNotes ?? null,
      d.tattooNotes ?? null,
      d.voiceNotes ?? null,
      nextIsReal ? 1 : 0,
      nextConsent ? 1 : 0,
      d.consentNotes ?? null,
      now,
      id,
    )
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM character_profiles WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  const hydrated = updated ? await hydrateCharacters(c.env.DB, [updated]) : [];
  return c.json({ character: hydrated[0] ?? null });
});

characterRoutes.post('/:id/references', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as {
    mediaAssetId?: string;
    label?: string;
  } | null;
  if (!body?.mediaAssetId) {
    return c.json({ error: 'mediaAssetId is required.' }, 400);
  }

  await c.env.DB.prepare(
    'INSERT INTO character_references (id, character_profile_id, media_asset_id, label, sort_order, created_at) VALUES (?, ?, ?, ?, 0, ?)',
  )
    .bind(crypto.randomUUID(), id, body.mediaAssetId, body.label?.trim() ?? '', new Date().toISOString())
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM character_profiles WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
  const hydrated = updated ? await hydrateCharacters(c.env.DB, [updated]) : [];
  return c.json({ character: hydrated[0] ?? null }, 201);
});

characterRoutes.delete('/:id/references/:refId', async (c) => {
  const id = c.req.param('id');
  const refId = c.req.param('refId');
  await c.env.DB.prepare(
    'DELETE FROM character_references WHERE id = ? AND character_profile_id = ?',
  )
    .bind(refId, id)
    .run();
  return c.json({ deleted: true });
});

characterRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare('DELETE FROM character_profiles WHERE id = ?').bind(id).run();
  return c.json({ deleted: true });
});
