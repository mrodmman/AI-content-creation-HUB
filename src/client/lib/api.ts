import type {
  AppSettingsBundle,
  AuthStatus,
  CharacterProfile,
  Collection,
  GenerationJob,
  MediaAsset,
  ModelCategory,
  ModelPreset,
  ModelVersionRecord,
  SavedPrompt,
  StudioModel,
  StudioType,
  SystemStatus,
  TelegramDeliveryRecord,
  UsageSummary,
} from '../../shared/types';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(data.error || `Request failed (${res.status})`),
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
    );
  }
  return data as T;
}

export const api = {
  // Auth
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  login: (password: string) =>
    request<{ ok: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  // System
  getSystemStatus: () => request<SystemStatus>('/api/system/status'),
  testReplicate: () =>
    request<{ ok: boolean; accountLabel?: string; error?: string; mocked: boolean }>(
      '/api/system/test-replicate',
      { method: 'POST' },
    ),
  testTelegram: () =>
    request<{ ok: boolean; mocked: boolean; deliveryId: string; messageId?: string; error?: string }>(
      '/api/system/test-telegram',
      { method: 'POST' },
    ),

  // Models
  listModels: (params?: { category?: string; enabledOnly?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.enabledOnly) qs.set('enabledOnly', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ models: StudioModel[] }>(`/api/models${suffix}`);
  },
  importModel: (payload: {
    source: string;
    displayName?: string;
    category?: ModelCategory;
    estimatedCostUsd?: number | null;
    pricingUnit?: string;
  }) =>
    request<{ model: StudioModel; importedFromMock: boolean }>('/api/models/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateModel: (
    id: string,
    patch: Partial<{
      displayName: string;
      description: string;
      category: ModelCategory;
      defaultParams: Record<string, unknown>;
      lastUsedParams: Record<string, unknown>;
      estimatedCostUsd: number | null;
      pricingUnit: string;
      isFavorite: boolean;
      isEnabled: boolean;
    }>,
  ) =>
    request<{ model: StudioModel }>(`/api/models/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  duplicateModel: (id: string) =>
    request<{ model: StudioModel }>(`/api/models/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    }),
  refreshModelVersion: (id: string, applyVersion = true) =>
    request<{
      model: StudioModel;
      versionChanged: boolean;
      previousVersionId: string | null;
      latestVersionId: string | null;
      preservedSavedConfig: boolean;
    }>(`/api/models/${encodeURIComponent(id)}/refresh-version`, {
      method: 'POST',
      body: JSON.stringify({ applyVersion }),
    }),
  listModelVersions: (id: string) =>
    request<{ versions: ModelVersionRecord[] }>(`/api/models/${encodeURIComponent(id)}/versions`),
  listModelPresets: (id: string) =>
    request<{ presets: ModelPreset[] }>(`/api/models/${encodeURIComponent(id)}/presets`),
  createModelPreset: (
    id: string,
    payload: { name: string; description?: string; params: Record<string, unknown>; isDefault?: boolean },
  ) =>
    request<{ preset: ModelPreset }>(`/api/models/${encodeURIComponent(id)}/presets`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteModelPreset: (id: string, presetId: string) =>
    request<{ deleted: boolean }>(
      `/api/models/${encodeURIComponent(id)}/presets/${encodeURIComponent(presetId)}`,
      { method: 'DELETE' },
    ),
  deleteModel: (id: string) =>
    request<{ deleted: boolean }>(`/api/models/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Generations
  listGenerations: (params?: {
    studioType?: string;
    status?: string;
    modelId?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.studioType) qs.set('studioType', params.studioType);
    if (params?.status) qs.set('status', params.status);
    if (params?.modelId) qs.set('modelId', params.modelId);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ jobs: GenerationJob[] }>(`/api/generations${suffix}`);
  },
  submitGeneration: (payload: {
    modelId: string;
    studioType: StudioType;
    inputParams: Record<string, unknown>;
    sendToTelegram: boolean;
    characterProfileId?: string | null;
    clientRequestId: string;
    confirmedExpensive?: boolean;
  }) =>
    request<{ job: GenerationJob; deduplicated: boolean }>('/api/generations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pollGeneration: (id: string) =>
    request<{ job: GenerationJob }>(`/api/generations/${encodeURIComponent(id)}/poll`, {
      method: 'POST',
    }),
  cancelGeneration: (id: string) =>
    request<{ job: GenerationJob }>(`/api/generations/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    }),
  sendGenerationToTelegram: (id: string, assetId?: string) =>
    request<{ ok: boolean; status: string; error?: string; job: GenerationJob }>(
      `/api/generations/${encodeURIComponent(id)}/send-telegram`,
      {
        method: 'POST',
        body: JSON.stringify(assetId ? { assetId } : {}),
      },
    ),

  // Media & Gallery
  uploadMedia: async (file: File, assetKind: 'reference' | 'character_reference' | 'mask' = 'reference', title?: string) => {
    const form = new FormData();
    form.append('file', file);
    form.append('assetKind', assetKind);
    if (title) form.append('title', title);
    return request<{ asset: MediaAsset }>('/api/media/upload', {
      method: 'POST',
      body: form,
    });
  },
  listGallery: (params?: {
    q?: string;
    mediaType?: string;
    modelId?: string;
    collectionId?: string;
    favoriteOnly?: boolean;
    assetKind?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.mediaType && params.mediaType !== 'all') qs.set('mediaType', params.mediaType);
    if (params?.modelId && params.modelId !== 'all') qs.set('modelId', params.modelId);
    if (params?.collectionId && params.collectionId !== 'all')
      qs.set('collectionId', params.collectionId);
    if (params?.favoriteOnly) qs.set('favoriteOnly', 'true');
    if (params?.assetKind) qs.set('assetKind', params.assetKind);
    if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params?.dateTo) qs.set('dateTo', params.dateTo);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ assets: MediaAsset[] }>(`/api/gallery${suffix}`);
  },
  updateAsset: (id: string, patch: { title?: string; isFavorite?: boolean }) =>
    request<{ ok: boolean }>(`/api/gallery/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteAsset: (id: string) =>
    request<{ deleted: boolean }>(`/api/gallery/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  sendAssetToTelegram: (id: string) =>
    request<{ ok: boolean; status: string; error?: string }>(
      `/api/gallery/${encodeURIComponent(id)}/send-telegram`,
      { method: 'POST' },
    ),
  bulkGalleryAction: (payload: {
    action: 'delete' | 'favorite' | 'unfavorite' | 'add-to-collection' | 'send-telegram';
    assetIds: string[];
    collectionId?: string;
  }) =>
    request<{ ok: boolean; affected?: number }>('/api/gallery/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Collections
  listCollections: () => request<{ collections: Collection[] }>('/api/collections'),
  createCollection: (payload: { name: string; description?: string }) =>
    request<{ collection: Collection }>('/api/collections', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addToCollection: (collectionId: string, assetId: string) =>
    request<{ ok: boolean }>(`/api/collections/${encodeURIComponent(collectionId)}/items`, {
      method: 'POST',
      body: JSON.stringify({ assetId }),
    }),
  removeFromCollection: (collectionId: string, assetId: string) =>
    request<{ ok: boolean }>(
      `/api/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(assetId)}`,
      { method: 'DELETE' },
    ),
  deleteCollection: (collectionId: string) =>
    request<{ deleted: boolean }>(`/api/collections/${encodeURIComponent(collectionId)}`, {
      method: 'DELETE',
    }),

  // Prompt Library
  listPrompts: () => request<{ prompts: SavedPrompt[] }>('/api/prompts'),
  createPrompt: (payload: {
    name: string;
    promptText: string;
    negativePrompt?: string;
    category?: string;
    tags?: string[];
    preferredModelId?: string | null;
    characterProfileId?: string | null;
    savedParams?: Record<string, unknown>;
    isFavorite?: boolean;
  }) =>
    request<{ prompt: SavedPrompt }>('/api/prompts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePrompt: (id: string, patch: Partial<SavedPrompt>) =>
    request<{ prompt: SavedPrompt }>(`/api/prompts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  duplicatePrompt: (id: string) =>
    request<{ prompt: SavedPrompt }>(`/api/prompts/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    }),
  deletePrompt: (id: string) =>
    request<{ deleted: boolean }>(`/api/prompts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Character Profiles
  listCharacters: () => request<{ characters: CharacterProfile[] }>('/api/characters'),
  createCharacter: (payload: Partial<CharacterProfile> & { name: string }) =>
    request<{ character: CharacterProfile }>('/api/characters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCharacter: (id: string, patch: Partial<CharacterProfile>) =>
    request<{ character: CharacterProfile }>(`/api/characters/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  addCharacterReference: (id: string, mediaAssetId: string, label?: string) =>
    request<{ character: CharacterProfile }>(
      `/api/characters/${encodeURIComponent(id)}/references`,
      {
        method: 'POST',
        body: JSON.stringify({ mediaAssetId, label }),
      },
    ),
  deleteCharacterReference: (id: string, refId: string) =>
    request<{ deleted: boolean }>(
      `/api/characters/${encodeURIComponent(id)}/references/${encodeURIComponent(refId)}`,
      { method: 'DELETE' },
    ),
  deleteCharacter: (id: string) =>
    request<{ deleted: boolean }>(`/api/characters/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Usage, Settings, Telegram Deliveries
  getUsage: () => request<{ usage: UsageSummary }>('/api/usage'),
  getSettings: () => request<{ settings: AppSettingsBundle }>('/api/settings'),
  updateSettings: (patch: Partial<AppSettingsBundle>) =>
    request<{ settings: AppSettingsBundle }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  listTelegramDeliveries: (limit = 50) =>
    request<{ deliveries: TelegramDeliveryRecord[] }>(`/api/telegram/deliveries?limit=${limit}`),
  retryTelegramDelivery: (deliveryId: string) =>
    request<{ ok: boolean; status: string; error?: string }>(
      `/api/telegram/deliveries/${encodeURIComponent(deliveryId)}/retry`,
      { method: 'POST' },
    ),
};
