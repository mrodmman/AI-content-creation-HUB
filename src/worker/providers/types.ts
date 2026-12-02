import type { JobStatus } from '../../shared/types';

export interface ProviderModelMetadata {
  provider: string;
  owner: string;
  name: string;
  identifier: string;
  displayName: string;
  description: string;
  coverImageUrl: string | null;
  isOfficial: boolean;
  versionHash: string | null;
  cogVersion: string | null;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  estimatedCostUsd: number | null;
  isMock: boolean;
}

export interface ProviderPredictionCreateInput {
  modelIdentifier: string;
  versionHash: string | null;
  isOfficial: boolean;
  input: Record<string, unknown>;
  webhookUrl?: string;
}

export interface ProviderPredictionResult {
  id: string;
  status: JobStatus;
  outputUrls: string[];
  error: string | null;
  logs: string | null;
  predictTimeSec: number | null;
  totalTimeSec: number | null;
  seed: number | null;
  confirmedCostUsd: number | null;
  raw: Record<string, unknown>;
}

export interface MediaProviderAdapter {
  readonly providerName: string;
  readonly isMock: boolean;
  verifyConnection(): Promise<{ ok: boolean; accountLabel?: string; error?: string }>;
  fetchModelMetadata(owner: string, name: string, versionHash?: string): Promise<ProviderModelMetadata>;
  createPrediction(params: ProviderPredictionCreateInput): Promise<ProviderPredictionResult>;
  getPrediction(predictionId: string): Promise<ProviderPredictionResult>;
  cancelPrediction(predictionId: string): Promise<ProviderPredictionResult>;
  uploadInputFile(bytes: Uint8Array, mimeType: string, filename: string): Promise<string>;
  getWebhookSigningSecret(): Promise<string | null>;
}
