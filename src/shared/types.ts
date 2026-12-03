export type ModelCategory =
  | 'text-to-image'
  | 'image-to-image'
  | 'image-editing'
  | 'text-to-video'
  | 'image-to-video'
  | 'upscaling'
  | 'audio'
  | 'other';

export const MODEL_CATEGORIES: Array<{ value: ModelCategory; label: string; studio: StudioType }> = [
  { value: 'text-to-image', label: 'Text to Image', studio: 'image' },
  { value: 'image-to-image', label: 'Image to Image', studio: 'edit' },
  { value: 'image-editing', label: 'Image Editing', studio: 'edit' },
  { value: 'text-to-video', label: 'Text to Video', studio: 'video' },
  { value: 'image-to-video', label: 'Image to Video', studio: 'video' },
  { value: 'upscaling', label: 'Upscaling', studio: 'edit' },
  { value: 'audio', label: 'Audio', studio: 'other' },
  { value: 'other', label: 'Other', studio: 'other' },
];

export type StudioType = 'image' | 'video' | 'edit' | 'upscale' | 'audio' | 'other';

export type JobStatus = 'pending' | 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';

export type MediaType = 'image' | 'video' | 'audio' | 'other';

export type AssetKind = 'generated' | 'reference' | 'character_reference' | 'mask';

export type TelegramMethod = 'sendPhoto' | 'sendVideo' | 'sendDocument' | 'sendMediaGroup' | 'sendMessage';

export type TelegramDeliveryStatus = 'pending' | 'sent' | 'failed' | 'skipped';

export type TelegramTriggerType = 'auto' | 'manual' | 'retry' | 'test' | 'failure_alert';

export type SchemaFieldControl =
  | 'textarea'
  | 'text'
  | 'number'
  | 'slider'
  | 'boolean'
  | 'select'
  | 'file'
  | 'file-array'
  | 'json';

export interface ParsedSchemaField {
  key: string;
  title: string;
  description: string;
  control: SchemaFieldControl;
  rawType: string;
  format?: string;
  required: boolean;
  defaultValue?: unknown;
  minimum?: number;
  maximum?: number;
  step?: number;
  enumOptions?: Array<string | number>;
  accept?: string;
  order: number;
  group: 'primary' | 'common' | 'advanced';
  isInteger?: boolean;
}

export interface ParsedInputSchema {
  fields: ParsedSchemaField[];
  primaryFields: ParsedSchemaField[];
  commonFields: ParsedSchemaField[];
  advancedFields: ParsedSchemaField[];
  hasUnparsedComplexFields: boolean;
  supportsOutputCount: boolean;
  outputCountKey?: string;
  fileFieldKeys: string[];
  rawSchema: Record<string, unknown>;
}

export interface StudioModel {
  id: string;
  displayName: string;
  owner: string;
  name: string;
  identifier: string;
  currentVersionId: string | null;
  provider: string;
  description: string;
  category: ModelCategory;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  defaultParams: Record<string, unknown>;
  lastUsedParams: Record<string, unknown>;
  estimatedCostUsd: number | null;
  pricingUnit: string;
  coverImageUrl: string | null;
  isOfficial: boolean;
  isFavorite: boolean;
  isEnabled: boolean;
  isMock: boolean;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface ModelVersionRecord {
  id: string;
  modelId: string;
  versionHash: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  cogVersion: string | null;
  isActive: boolean;
  fetchedAt: string;
  createdAt: string;
}

export interface ModelPreset {
  id: string;
  modelId: string;
  name: string;
  description: string;
  params: Record<string, unknown>;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  jobId: string | null;
  r2Key: string;
  thumbnailR2Key: string | null;
  assetKind: AssetKind;
  mediaType: MediaType;
  title: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sha256: string | null;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
  url: string;
  collectionIds?: string[];
  job?: {
    id: string;
    modelId: string | null;
    modelDisplayName: string;
    modelIdentifier: string;
    prompt: string;
    studioType: StudioType;
    inputParams: Record<string, unknown>;
    seed: number | null;
    estimatedCostUsd: number | null;
    confirmedCostUsd: number | null;
    createdAt: string;
  };
}

export interface GenerationJob {
  id: string;
  clientRequestId: string | null;
  provider: string;
  providerPredictionId: string | null;
  modelId: string | null;
  modelDisplayName: string;
  modelIdentifier: string;
  modelVersionHash: string | null;
  studioType: StudioType;
  status: JobStatus;
  prompt: string;
  inputParams: Record<string, unknown>;
  outputUrls: string[];
  errorMessage: string | null;
  logs: string | null;
  estimatedCostUsd: number | null;
  confirmedCostUsd: number | null;
  predictTimeSec: number | null;
  totalTimeSec: number | null;
  seed: number | null;
  sendToTelegram: boolean;
  characterProfileId: string | null;
  isMock: boolean;
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  assets: MediaAsset[];
  telegramDeliveries: TelegramDeliveryRecord[];
}

export interface TelegramDeliveryRecord {
  id: string;
  jobId: string | null;
  mediaAssetId: string | null;
  triggerType: TelegramTriggerType;
  method: TelegramMethod;
  status: TelegramDeliveryStatus;
  telegramMessageId: string | null;
  caption: string;
  errorMessage: string | null;
  fileSizeBytes: number | null;
  attemptCount: number;
  idempotencyKey: string | null;
  createdAt: string;
  sentAt: string | null;
  updatedAt: string;
}

export interface CharacterProfile {
  id: string;
  name: string;
  description: string;
  preferredModelId: string | null;
  triggerWord: string;
  defaultParams: Record<string, unknown>;
  appearanceNotes: string;
  clothingStyleNotes: string;
  tattooNotes: string;
  voiceNotes: string;
  isRealPerson: boolean;
  consentConfirmed: boolean;
  consentNotes: string;
  createdAt: string;
  updatedAt: string;
  references: Array<{
    id: string;
    mediaAssetId: string;
    label: string;
    sortOrder: number;
    url: string;
    mimeType: string;
    title: string;
  }>;
}

export interface SavedPrompt {
  id: string;
  name: string;
  promptText: string;
  negativePrompt: string;
  category: string;
  tags: string[];
  preferredModelId: string | null;
  characterProfileId: string | null;
  savedParams: Record<string, unknown>;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  coverAssetId: string | null;
  coverUrl: string | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TelegramSettings {
  enabled: boolean;
  autoSendImages: boolean;
  autoSendVideos: boolean;
  includeMetadata: boolean;
  includePrompt: boolean;
  sendFailureNotifications: boolean;
  manualOnly: boolean;
}

export interface BudgetSettings {
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  expensiveConfirmThresholdUsd: number;
  enforceHardStop: boolean;
}

export interface StudioSettings {
  defaultAspectRatio: string;
  defaultPollIntervalMs: number;
  showDemoBanner: boolean;
}

export interface AppSettingsBundle {
  telegram: TelegramSettings;
  budget: BudgetSettings;
  studio: StudioSettings;
}

export interface AuthStatus {
  authenticated: boolean;
  authMode: 'cloudflare-access' | 'password' | 'dev-bypass' | null;
  passwordConfigured: boolean;
  accessConfigured: boolean;
  userEmail?: string;
}

export interface SystemStatus {
  environment: string;
  appName: string;
  appBaseUrl: string;
  webhookEndpoint: string;
  userEmail: string;
  authMode: 'cloudflare-access' | 'password' | 'dev-bypass';
  replicateConfigured: boolean;
  replicateWebhookSecretConfigured: boolean;
  telegramConfigured: boolean;
  mockModeActive: boolean;
  databaseConnected: boolean;
  storageConnected: boolean;
}

export interface UsageSummary {
  todayCount: number;
  monthCount: number;
  totalCount: number;
  succeededCount: number;
  failedCount: number;
  todayEstimatedCostUsd: number;
  monthEstimatedCostUsd: number;
  monthConfirmedCostUsd: number;
  totalEstimatedCostUsd: number;
  totalConfirmedCostUsd: number;
  storageBytesUsed: number;
  storageAssetCount: number;
  telegramSentCount: number;
  telegramFailedCount: number;
  byModel: Array<{
    modelId: string | null;
    modelIdentifier: string;
    modelDisplayName: string;
    totalRuns: number;
    succeededRuns: number;
    failedRuns: number;
    estimatedCostUsd: number;
    confirmedCostUsd: number;
  }>;
  dailySeries: Array<{
    date: string;
    totalRuns: number;
    succeededRuns: number;
    failedRuns: number;
    estimatedCostUsd: number;
  }>;
  budget: BudgetSettings;
}
