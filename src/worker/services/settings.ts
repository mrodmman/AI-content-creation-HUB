import type {
  AppSettingsBundle,
  BudgetSettings,
  StudioSettings,
  TelegramSettings,
} from '../../shared/types';
import { safeJsonParse } from '../lib/security';

export const DEFAULT_TELEGRAM_SETTINGS: TelegramSettings = {
  enabled: true,
  autoSendImages: true,
  autoSendVideos: true,
  includeMetadata: true,
  includePrompt: false, // Prompt inclusion disabled by default per specification
  sendFailureNotifications: true,
  manualOnly: false,
};

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  dailyLimitUsd: 10,
  monthlyLimitUsd: 100,
  expensiveConfirmThresholdUsd: 0.25,
  enforceHardStop: false,
};

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  defaultAspectRatio: '1:1',
  defaultPollIntervalMs: 2500,
  showDemoBanner: true,
};

export async function getAppSettings(db: D1Database): Promise<AppSettingsBundle> {
  const { results } = await db
    .prepare('SELECT key, value_json FROM app_settings WHERE key IN (?, ?, ?)')
    .bind('telegram', 'budget', 'studio')
    .all<{ key: string; value_json: string }>();

  const map = new Map<string, string>();
  for (const row of results ?? []) {
    map.set(row.key, row.value_json);
  }

  return {
    telegram: {
      ...DEFAULT_TELEGRAM_SETTINGS,
      ...safeJsonParse<Partial<TelegramSettings>>(map.get('telegram'), {}),
    },
    budget: {
      ...DEFAULT_BUDGET_SETTINGS,
      ...safeJsonParse<Partial<BudgetSettings>>(map.get('budget'), {}),
    },
    studio: {
      ...DEFAULT_STUDIO_SETTINGS,
      ...safeJsonParse<Partial<StudioSettings>>(map.get('studio'), {}),
    },
  };
}

export async function updateAppSettings(
  db: D1Database,
  patch: Partial<AppSettingsBundle>,
): Promise<AppSettingsBundle> {
  const current = await getAppSettings(db);
  const next: AppSettingsBundle = {
    telegram: patch.telegram ? { ...current.telegram, ...patch.telegram } : current.telegram,
    budget: patch.budget ? { ...current.budget, ...patch.budget } : current.budget,
    studio: patch.studio ? { ...current.studio, ...patch.studio } : current.studio,
  };

  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  if (patch.telegram) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        )
        .bind('telegram', JSON.stringify(next.telegram), now),
    );
  }
  if (patch.budget) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        )
        .bind('budget', JSON.stringify(next.budget), now),
    );
  }
  if (patch.studio) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        )
        .bind('studio', JSON.stringify(next.studio), now),
    );
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }

  return next;
}
