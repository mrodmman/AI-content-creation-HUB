import type { JobStatus } from '../../shared/types';
import { redactSecrets } from '../lib/security';
import type {
  MediaProviderAdapter,
  ProviderModelMetadata,
  ProviderPredictionCreateInput,
  ProviderPredictionResult,
} from './types';

const REPLICATE_API_BASE = 'https://api.replicate.com/v1';

let cachedWebhookSecret: { secret: string; fetchedAt: number } | null = null;

function mapReplicateStatus(status: unknown): JobStatus {
  switch (status) {
    case 'starting':
      return 'starting';
    case 'processing':
      return 'processing';
    case 'succeeded':
      return 'succeeded';
    case 'failed':
      return 'failed';
    case 'canceled':
      return 'canceled';
    default:
      return 'pending';
  }
}

export function extractOutputUrls(output: unknown): string[] {
  if (!output) return [];
  if (typeof output === 'string') {
    return /^https?:\/\//i.test(output) ? [output] : [];
  }
  if (Array.isArray(output)) {
    const urls: string[] = [];
    for (const item of output) {
      if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
        urls.push(item);
      } else if (item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string') {
        urls.push((item as { url: string }).url);
      }
    }
    return urls;
  }
  if (typeof output === 'object') {
    const obj = output as Record<string, unknown>;
    if (typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url)) {
      return [obj.url];
    }
    if (Array.isArray(obj.images)) {
      return extractOutputUrls(obj.images);
    }
    if (typeof obj.video === 'string' && /^https?:\/\//i.test(obj.video)) {
      return [obj.video];
    }
  }
  return [];
}

function extractSeedFromPrediction(raw: Record<string, unknown>): number | null {
  const input = raw.input as Record<string, unknown> | undefined;
  if (input && typeof input.seed === 'number' && Number.isFinite(input.seed)) {
    return Math.trunc(input.seed);
  }
  const logs = typeof raw.logs === 'string' ? raw.logs : '';
  const match = /seed[:=\s]+(\d{1,12})/i.exec(logs);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function normalizeReplicatePrediction(raw: Record<string, unknown>): ProviderPredictionResult {
  const metrics = (raw.metrics ?? {}) as Record<string, unknown>;
  const predictTimeSec =
    typeof metrics.predict_time === 'number' ? metrics.predict_time : null;
  const totalTimeSec =
    typeof metrics.total_time === 'number' ? metrics.total_time : null;

  return {
    id: String(raw.id ?? ''),
    status: mapReplicateStatus(raw.status),
    outputUrls: extractOutputUrls(raw.output),
    error: typeof raw.error === 'string' ? redactSecrets(raw.error) : null,
    logs: typeof raw.logs === 'string' ? raw.logs.slice(-4000) : null,
    predictTimeSec,
    totalTimeSec,
    seed: extractSeedFromPrediction(raw),
    confirmedCostUsd: null,
    raw,
  };
}

export class ReplicateProviderAdapter implements MediaProviderAdapter {
  readonly providerName = 'replicate';
  readonly isMock = false;

  constructor(
    private readonly apiToken: string,
    private readonly staticWebhookSecret?: string,
  ) {}

  private async requestJson<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const url = path.startsWith('http') ? path : `${REPLICATE_API_BASE}${path}`;
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.apiToken}`);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      let detail = `Replicate API request failed (${res.status})`;
      try {
        const errJson = (await res.json()) as { detail?: string; title?: string; error?: string };
        detail = errJson.detail || errJson.error || errJson.title || detail;
      } catch {
        // Ignore non-JSON error body
      }
      throw new Error(redactSecrets(detail));
    }
    return (await res.json()) as T;
  }

  async verifyConnection(): Promise<{ ok: boolean; accountLabel?: string; error?: string }> {
    try {
      const account = await this.requestJson<{ username?: string; name?: string; type?: string }>(
        '/account',
      );
      const label = account.username || account.name || 'Connected Replicate Account';
      return { ok: true, accountLabel: label };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? redactSecrets(err.message) : 'Failed to verify Replicate token.',
      };
    }
  }

  async fetchModelMetadata(
    owner: string,
    name: string,
    versionHash?: string,
  ): Promise<ProviderModelMetadata> {
    const model = await this.requestJson<{
      owner?: string;
      name?: string;
      description?: string;
      cover_image_url?: string | null;
      is_official?: boolean;
      latest_version?: {
        id?: string;
        cog_version?: string;
        openapi_schema?: Record<string, unknown>;
      } | null;
    }>(`/models/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);

    let resolvedVersion = model.latest_version ?? null;
    if (versionHash) {
      const explicitVersion = await this.requestJson<{
        id?: string;
        cog_version?: string;
        openapi_schema?: Record<string, unknown>;
      }>(
        `/models/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/versions/${encodeURIComponent(versionHash)}`,
      );
      resolvedVersion = explicitVersion;
    }

    const openApiSchema = (resolvedVersion?.openapi_schema ?? {}) as Record<string, unknown>;
    const components = openApiSchema.components as
      | { schemas?: { Output?: Record<string, unknown> } }
      | undefined;

    const cleanOwner = model.owner || owner;
    const cleanName = model.name || name;
    const displayName = cleanName
      .split(/[-_]+/)
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
      .join(' ');

    return {
      provider: 'replicate',
      owner: cleanOwner,
      name: cleanName,
      identifier: `${cleanOwner}/${cleanName}`,
      displayName: displayName || `${cleanOwner}/${cleanName}`,
      description: model.description || '',
      coverImageUrl: model.cover_image_url ?? null,
      isOfficial: Boolean(model.is_official),
      versionHash: resolvedVersion?.id ?? versionHash ?? null,
      cogVersion: resolvedVersion?.cog_version ?? null,
      inputSchema: openApiSchema,
      outputSchema: components?.schemas?.Output ?? {},
      estimatedCostUsd: null,
      isMock: false,
    };
  }

  async createPrediction(params: ProviderPredictionCreateInput): Promise<ProviderPredictionResult> {
    const body: Record<string, unknown> = {
      input: params.input,
    };

    if (params.webhookUrl && /^https:\/\//i.test(params.webhookUrl)) {
      body.webhook = params.webhookUrl;
      body.webhook_events_filter = ['start', 'output', 'completed'];
    }

    let endpoint = '/predictions';
    if (params.versionHash) {
      body.version = params.versionHash;
    } else if (params.isOfficial) {
      const [owner, name] = params.modelIdentifier.split('/');
      endpoint = `/models/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/predictions`;
    } else {
      body.version = params.modelIdentifier;
    }

    const raw = await this.requestJson<Record<string, unknown>>(endpoint, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return normalizeReplicatePrediction(raw);
  }

  async getPrediction(predictionId: string): Promise<ProviderPredictionResult> {
    const raw = await this.requestJson<Record<string, unknown>>(
      `/predictions/${encodeURIComponent(predictionId)}`,
    );
    return normalizeReplicatePrediction(raw);
  }

  async cancelPrediction(predictionId: string): Promise<ProviderPredictionResult> {
    const raw = await this.requestJson<Record<string, unknown>>(
      `/predictions/${encodeURIComponent(predictionId)}/cancel`,
      { method: 'POST' },
    );
    return normalizeReplicatePrediction(raw);
  }

  /**
   * Upload a private reference file directly to Replicate's Files API (`POST /v1/files`)
   * so our private R2 bucket never has to be publicly exposed.
   */
  async uploadInputFile(bytes: Uint8Array, mimeType: string, filename: string): Promise<string> {
    const form = new FormData();
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const blob = new Blob([arrayBuffer], { type: mimeType });
    form.append('content', blob, filename);

    const res = await this.requestJson<{
      urls?: { get?: string };
    }>('/files', {
      method: 'POST',
      body: form,
    });

    const fileUrl = res.urls?.get;
    if (!fileUrl) {
      throw new Error('Replicate Files API did not return a file URL.');
    }
    return fileUrl;
  }

  async getWebhookSigningSecret(): Promise<string | null> {
    if (this.staticWebhookSecret && this.staticWebhookSecret.trim() !== '') {
      return this.staticWebhookSecret.trim();
    }
    if (cachedWebhookSecret && Date.now() - cachedWebhookSecret.fetchedAt < 30 * 60 * 1000) {
      return cachedWebhookSecret.secret;
    }
    try {
      const res = await this.requestJson<{ key?: string }>('/webhooks/default/secret');
      if (res.key) {
        cachedWebhookSecret = { secret: res.key, fetchedAt: Date.now() };
        return res.key;
      }
      return null;
    } catch {
      return null;
    }
  }
}
