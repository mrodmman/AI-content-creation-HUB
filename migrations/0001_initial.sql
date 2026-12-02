-- Kraken Creator Studio — Initial Cloudflare D1 Schema
-- Note: API credentials and tokens are NEVER stored in D1. They live exclusively in Cloudflare Worker secrets.

PRAGMA foreign_keys = ON;

-- 1. Models (Dynamic Model Manager)
CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  identifier TEXT NOT NULL,
  current_version_id TEXT,
  provider TEXT NOT NULL DEFAULT 'replicate',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'text-to-image'
    CHECK (category IN (
      'text-to-image',
      'image-to-image',
      'image-editing',
      'text-to-video',
      'image-to-video',
      'upscaling',
      'audio',
      'other'
    )),
  input_schema_json TEXT NOT NULL DEFAULT '{}',
  output_schema_json TEXT NOT NULL DEFAULT '{}',
  default_params_json TEXT NOT NULL DEFAULT '{}',
  last_used_params_json TEXT NOT NULL DEFAULT '{}',
  estimated_cost_usd REAL,
  pricing_unit TEXT NOT NULL DEFAULT 'per_run',
  cover_image_url TEXT,
  is_official INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  is_mock INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_models_identifier ON models(identifier);
CREATE INDEX IF NOT EXISTS idx_models_category ON models(category);
CREATE INDEX IF NOT EXISTS idx_models_favorite ON models(is_favorite, is_enabled);

-- 2. Model Versions (Manual refresh history without silently altering saved configs)
CREATE TABLE IF NOT EXISTS model_versions (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  version_hash TEXT NOT NULL,
  input_schema_json TEXT NOT NULL DEFAULT '{}',
  output_schema_json TEXT NOT NULL DEFAULT '{}',
  cog_version TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_model_versions_model ON model_versions(model_id, is_active);

-- 3. Model Presets (Reusable parameter snapshots per model)
CREATE TABLE IF NOT EXISTS model_presets (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  params_json TEXT NOT NULL DEFAULT '{}',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_model_presets_model ON model_presets(model_id);

-- 4. Character Profiles (Authorized identity & character reference presets)
CREATE TABLE IF NOT EXISTS character_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  preferred_model_id TEXT REFERENCES models(id) ON DELETE SET NULL,
  trigger_word TEXT NOT NULL DEFAULT '',
  default_params_json TEXT NOT NULL DEFAULT '{}',
  appearance_notes TEXT NOT NULL DEFAULT '',
  clothing_style_notes TEXT NOT NULL DEFAULT '',
  tattoo_notes TEXT NOT NULL DEFAULT '',
  voice_notes TEXT NOT NULL DEFAULT '',
  is_real_person INTEGER NOT NULL DEFAULT 0,
  consent_confirmed INTEGER NOT NULL DEFAULT 0,
  consent_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_character_profiles_name ON character_profiles(name);

-- 5. Generation Jobs (Async lifecycle tracking)
CREATE TABLE IF NOT EXISTS generation_jobs (
  id TEXT PRIMARY KEY,
  client_request_id TEXT UNIQUE,
  provider TEXT NOT NULL DEFAULT 'replicate',
  provider_prediction_id TEXT,
  model_id TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_display_name TEXT NOT NULL,
  model_identifier TEXT NOT NULL,
  model_version_hash TEXT,
  studio_type TEXT NOT NULL DEFAULT 'image'
    CHECK (studio_type IN ('image', 'video', 'edit', 'upscale', 'audio', 'other')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'starting', 'processing', 'succeeded', 'failed', 'canceled')),
  prompt TEXT NOT NULL DEFAULT '',
  input_params_json TEXT NOT NULL DEFAULT '{}',
  output_urls_json TEXT NOT NULL DEFAULT '[]',
  error_message TEXT,
  logs TEXT,
  estimated_cost_usd REAL,
  confirmed_cost_usd REAL,
  predict_time_sec REAL,
  total_time_sec REAL,
  seed INTEGER,
  send_to_telegram INTEGER NOT NULL DEFAULT 1,
  character_profile_id TEXT REFERENCES character_profiles(id) ON DELETE SET NULL,
  is_mock INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'studio-user',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  started_at TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_generation_jobs_prediction ON generation_jobs(provider_prediction_id);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_status ON generation_jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_model ON generation_jobs(model_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_studio ON generation_jobs(studio_type, created_at DESC);

-- 6. Media Assets (Private R2 storage metadata)
CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
  r2_key TEXT NOT NULL UNIQUE,
  thumbnail_r2_key TEXT,
  asset_kind TEXT NOT NULL DEFAULT 'generated'
    CHECK (asset_kind IN ('generated', 'reference', 'character_reference', 'mask')),
  media_type TEXT NOT NULL DEFAULT 'image'
    CHECK (media_type IN ('image', 'video', 'audio', 'other')),
  title TEXT NOT NULL DEFAULT '',
  original_filename TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  duration_sec REAL,
  sha256 TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_media_assets_job ON media_assets(job_id);
CREATE INDEX IF NOT EXISTS idx_media_assets_gallery ON media_assets(asset_kind, is_deleted, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_favorite ON media_assets(is_favorite, is_deleted);
CREATE INDEX IF NOT EXISTS idx_media_assets_type ON media_assets(media_type, is_deleted);

-- 7. Generation Outputs (Links generation jobs to individual stored media outputs)
CREATE TABLE IF NOT EXISTS generation_outputs (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES generation_jobs(id) ON DELETE CASCADE,
  media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  output_index INTEGER NOT NULL DEFAULT 0,
  media_type TEXT NOT NULL DEFAULT 'image',
  seed INTEGER,
  width INTEGER,
  height INTEGER,
  duration_sec REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_generation_outputs_job ON generation_outputs(job_id, output_index);

-- 8. Character References (Authorized reference images for character profiles)
CREATE TABLE IF NOT EXISTS character_references (
  id TEXT PRIMARY KEY,
  character_profile_id TEXT NOT NULL REFERENCES character_profiles(id) ON DELETE CASCADE,
  media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_character_references_profile ON character_references(character_profile_id, sort_order);

-- 9. Saved Prompts (Prompt Library)
CREATE TABLE IF NOT EXISTS saved_prompts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  prompt_text TEXT NOT NULL,
  negative_prompt TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  tags_json TEXT NOT NULL DEFAULT '[]',
  preferred_model_id TEXT REFERENCES models(id) ON DELETE SET NULL,
  character_profile_id TEXT REFERENCES character_profiles(id) ON DELETE SET NULL,
  saved_params_json TEXT NOT NULL DEFAULT '{}',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_saved_prompts_category ON saved_prompts(category, is_favorite);

-- 10. Collections (Gallery organization)
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  cover_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 11. Collection Items
CREATE TABLE IF NOT EXISTS collection_items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(collection_id, media_asset_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_items_collection ON collection_items(collection_id);
CREATE INDEX IF NOT EXISTS idx_collection_items_asset ON collection_items(media_asset_id);

-- 12. Telegram Delivery Records (Tracked independently from generation status)
CREATE TABLE IF NOT EXISTS telegram_deliveries (
  id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  trigger_type TEXT NOT NULL DEFAULT 'auto'
    CHECK (trigger_type IN ('auto', 'manual', 'retry', 'test', 'failure_alert')),
  method TEXT NOT NULL DEFAULT 'sendPhoto'
    CHECK (method IN ('sendPhoto', 'sendVideo', 'sendDocument', 'sendMediaGroup', 'sendMessage')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  telegram_message_id TEXT,
  caption TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  file_size_bytes INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_telegram_deliveries_job ON telegram_deliveries(job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telegram_deliveries_status ON telegram_deliveries(status, created_at DESC);

-- 13. Usage Records (Daily/monthly analytics & cost tracking)
CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES generation_jobs(id) ON DELETE SET NULL,
  model_id TEXT REFERENCES models(id) ON DELETE SET NULL,
  model_identifier TEXT NOT NULL,
  studio_type TEXT NOT NULL DEFAULT 'image',
  status TEXT NOT NULL,
  estimated_cost_usd REAL,
  confirmed_cost_usd REAL,
  predict_time_sec REAL,
  storage_bytes_delta INTEGER NOT NULL DEFAULT 0,
  recorded_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_usage_records_date ON usage_records(recorded_date);
CREATE INDEX IF NOT EXISTS idx_usage_records_model ON usage_records(model_id, recorded_date);

-- 14. Application Settings (Non-secret configuration only)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 15. Webhook Events (Idempotency guard against duplicate webhook deliveries)
CREATE TABLE IF NOT EXISTS webhook_events (
  webhook_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'replicate',
  prediction_id TEXT,
  event_status TEXT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 16. Rate Limit Buckets (Lightweight sliding-window protection)
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start_ms INTEGER NOT NULL
);

-- Seed default application settings (never secrets)
INSERT OR IGNORE INTO app_settings (key, value_json) VALUES
  ('telegram', '{"enabled":true,"autoSendImages":true,"autoSendVideos":true,"includeMetadata":true,"includePrompt":false,"sendFailureNotifications":true,"manualOnly":false}'),
  ('budget', '{"dailyLimitUsd":10,"monthlyLimitUsd":100,"expensiveConfirmThresholdUsd":0.25,"enforceHardStop":false}'),
  ('studio', '{"defaultAspectRatio":"1:1","defaultPollIntervalMs":2500,"showDemoBanner":true}');
