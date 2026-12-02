import { isMockModeEnabled } from '../lib/security';
import type { Env } from '../types';
import { MockReplicateProviderAdapter } from './mock';
import { ReplicateProviderAdapter } from './replicate';
import type { MediaProviderAdapter } from './types';

export function getMediaProvider(env: Env, providerName = 'replicate'): MediaProviderAdapter {
  if (providerName !== 'replicate') {
    throw new Error(`Unsupported provider: ${providerName}`);
  }
  if (isMockModeEnabled(env)) {
    return new MockReplicateProviderAdapter();
  }
  return new ReplicateProviderAdapter(
    env.REPLICATE_API_TOKEN as string,
    env.REPLICATE_WEBHOOK_SECRET,
  );
}
