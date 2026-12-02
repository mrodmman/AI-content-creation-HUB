import { extractDefaultParamsFromSchema } from '../../shared/schemaParser';
import { DEMO_MODEL_CATALOG } from '../providers/mock';
import type { Env } from '../types';

export async function ensureDemoDataSeeded(env: Env): Promise<{ seeded: boolean }> {
  const existingCount = await env.DB.prepare('SELECT COUNT(*) as cnt FROM models').first<{
    cnt: number;
  }>();
  if (existingCount && existingCount.cnt > 0) {
    return { seeded: false };
  }

  const now = new Date().toISOString();
  const modelIds: Record<string, string> = {};

  for (const blueprint of DEMO_MODEL_CATALOG) {
    const modelId = crypto.randomUUID();
    const versionRecordId = crypto.randomUUID();
    const identifier = `${blueprint.owner}/${blueprint.name}`;
    const defaults = extractDefaultParamsFromSchema(blueprint.inputSchema);
    modelIds[identifier] = modelId;

    await env.DB.prepare(
      `INSERT INTO models (
        id, display_name, owner, name, identifier, current_version_id, provider,
        description, category, input_schema_json, output_schema_json,
        default_params_json, last_used_params_json, estimated_cost_usd, pricing_unit,
        is_official, is_favorite, is_enabled, is_mock, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'replicate', ?, ?, ?, '{}', ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    )
      .bind(
        modelId,
        blueprint.displayName,
        blueprint.owner,
        blueprint.name,
        identifier,
        blueprint.versionHash,
        blueprint.description,
        blueprint.category,
        JSON.stringify(blueprint.inputSchema),
        JSON.stringify(defaults),
        JSON.stringify(defaults),
        blueprint.estimatedCostUsd,
        blueprint.pricingUnit,
        blueprint.isOfficial ? 1 : 0,
        blueprint.isFavorite ? 1 : 0,
        now,
        now,
      )
      .run();

    await env.DB.prepare(
      `INSERT INTO model_versions (
        id, model_id, version_hash, input_schema_json, output_schema_json,
        cog_version, is_active, fetched_at, created_at
      ) VALUES (?, ?, ?, ?, '{}', '0.14.0-mock', 1, ?, ?)`,
    )
      .bind(
        versionRecordId,
        modelId,
        blueprint.versionHash,
        JSON.stringify(blueprint.inputSchema),
        now,
        now,
      )
      .run();
  }

  // Starter demo character profile (fictional studio mascot)
  const charId = crypto.randomUUID();
  const loraModelId = modelIds['kraken-studio/flux-custom-lora'] ?? null;
  await env.DB.prepare(
    `INSERT INTO character_profiles (
      id, name, description, preferred_model_id, trigger_word, default_params_json,
      appearance_notes, clothing_style_notes, tattoo_notes, voice_notes,
      is_real_person, consent_confirmed, consent_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`,
  )
    .bind(
      charId,
      'Nova Vance (Demo Character)',
      '[DEMO PROFILE] Fictional cyberpunk creative director used to demonstrate reusable character presets and trigger words.',
      loraModelId,
      'NOVAVANCE_STYLE',
      JSON.stringify({ lora_scale: 0.95, guidance_scale: 3.5, aspect_ratio: '4:5' }),
      'Sharp editorial lighting, expressive eyes, silver-streaked dark hair, cinematic rim lighting.',
      'Matte charcoal technical jacket, subtle iridescent violet piping, minimal titanium accessories.',
      'Geometric geometric wave line-art on left forearm.',
      'Calm, resonant mid-alto studio narrator voice (for future audio/voice integrations).',
      'Fictional original character created for Demo Mode.',
      now,
      now,
    )
    .run();

  // Starter demo prompts
  const starterPrompts = [
    {
      name: 'Neon Editorial Studio Portrait (Demo)',
      prompt:
        'Editorial studio portrait in deep charcoal atmosphere, sculpted electric blue and soft violet rim lighting, 85mm lens, crisp skin texture, subtle volumetric haze, high contrast luxury campaign photography',
      category: 'Editorial',
      tags: ['portrait', 'studio', 'neon', 'editorial'],
      modelId: modelIds['black-forest-labs/flux-1.1-pro'] ?? null,
      characterId: null,
      params: { aspect_ratio: '4:3', output_format: 'png' },
      fav: 1,
    },
    {
      name: 'Nova Vance — Midnight Rooftop (Demo)',
      prompt:
        'NOVAVANCE_STYLE standing on a rain-slicked Tokyo rooftop at dusk, moody charcoal skyline, cobalt and violet reflections on wet glass, shallow depth of field, cinema still',
      category: 'Character',
      tags: ['character', 'lora', 'cinematic'],
      modelId: loraModelId,
      characterId: charId,
      params: { aspect_ratio: '4:5', lora_scale: 0.95 },
      fav: 1,
    },
    {
      name: 'Slow Orbit Product Motion (Demo)',
      prompt:
        'Smooth 180-degree cinematic camera orbit around a sleek obsidian glass perfume bottle resting on wet volcanic basalt, subtle electric blue refraction, slow floating mist particles',
      category: 'Video Motion',
      tags: ['video', 'product', 'motion'],
      modelId: modelIds['wan-video/wan-2.1-i2v-720p'] ?? null,
      characterId: null,
      params: { duration: 5, resolution: '720p', frames_per_second: 16 },
      fav: 0,
    },
  ];

  for (const p of starterPrompts) {
    await env.DB.prepare(
      `INSERT INTO saved_prompts (
        id, name, prompt_text, negative_prompt, category, tags_json,
        preferred_model_id, character_profile_id, saved_params_json,
        is_favorite, created_at, updated_at
      ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        p.name,
        p.prompt,
        p.category,
        JSON.stringify(p.tags),
        p.modelId,
        p.characterId,
        JSON.stringify(p.params),
        p.fav,
        now,
        now,
      )
      .run();
  }

  // Starter collections
  const starterCollections = [
    { name: 'Campaign Concepts', description: 'Hero frames and editorial art direction.' },
    { name: 'Video Storyboards', description: 'Approved keyframes ready for Image-to-Video.' },
  ];
  for (const c of starterCollections) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO collections (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(crypto.randomUUID(), c.name, c.description, now, now)
      .run();
  }

  return { seeded: true };
}
