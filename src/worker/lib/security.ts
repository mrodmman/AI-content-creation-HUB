import type { AuthUser, Env } from '../types';

const ALLOWED_REPLICATE_MEDIA_HOSTS = [
  'replicate.delivery',
  'pbxt.replicate.delivery',
  'api.replicate.com',
];

const ALLOWED_UPLOAD_MIME_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB for reference uploads

export function isConfiguredSecret(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^REPLACE_ME$/i.test(trimmed)) return false;
  return true;
}

export function isMockModeEnabled(env: Env): boolean {
  if (env.ENABLE_MOCK_MODE === 'true') return true;
  if (!isConfiguredSecret(env.REPLICATE_API_TOKEN)) return true;
  return false;
}

export function isAllowedReplicateMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_REPLICATE_MEDIA_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    );
  } catch {
    return false;
  }
}

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 120) || 'asset';
}

export function detectMagicMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: 47 49 46 38
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  // MP4: ....ftyp
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return 'video/mp4';
  }
  // WebM: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm';
  }
  // WAV: RIFF....WAVE
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return 'audio/wav';
  }
  // MP3: ID3 or FFFB/FFF3
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return 'audio/mpeg';
  }
  return null;
}

export function validateUploadedFile(
  bytes: Uint8Array,
  declaredMime: string,
  filename: string,
): { ok: true; mimeType: string; extension: string; mediaType: 'image' | 'video' | 'audio' } | { ok: false; error: string } {
  if (bytes.byteLength === 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, error: `File exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB upload limit.` };
  }

  const normalizedDeclared = declaredMime.split(';')[0]?.trim().toLowerCase() ?? '';
  const detectedMime = detectMagicMime(bytes);
  const resolvedMime = detectedMime || normalizedDeclared;

  if (!ALLOWED_UPLOAD_MIME_TYPES[resolvedMime]) {
    return {
      ok: false,
      error: `Unsupported file type (${resolvedMime || filename}). Allowed: PNG, JPEG, WebP, GIF, MP4, WebM, MP3, WAV.`,
    };
  }

  // Reject spoofed MIME types when magic bytes disagree on major type
  if (detectedMime && normalizedDeclared && ALLOWED_UPLOAD_MIME_TYPES[normalizedDeclared]) {
    const detectedMajor = detectedMime.split('/')[0];
    const declaredMajor = normalizedDeclared.split('/')[0];
    if (detectedMajor !== declaredMajor) {
      return {
        ok: false,
        error: 'Uploaded file contents do not match its declared MIME type.',
      };
    }
  }

  const mediaType = resolvedMime.startsWith('video/')
    ? 'video'
    : resolvedMime.startsWith('audio/')
      ? 'audio'
      : 'image';

  return {
    ok: true,
    mimeType: resolvedMime,
    extension: ALLOWED_UPLOAD_MIME_TYPES[resolvedMime],
    mediaType,
  };
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest('SHA-256', input as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Verify Replicate webhook authenticity per official documentation:
 * https://replicate.com/docs/topics/webhooks/verify-webhook
 *
 * Signed content: `${webhookId}.${webhookTimestamp}.${rawBody}`
 * Key: base64-decoded secret after stripping `whsec_` prefix.
 * Signature header: space-delimited `v1,<base64>` values.
 */
export async function verifyReplicateWebhook(params: {
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
  rawBody: string;
  signingSecret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): Promise<{ valid: boolean; reason?: string }> {
  const {
    webhookId,
    webhookTimestamp,
    webhookSignature,
    rawBody,
    signingSecret,
    toleranceSeconds = 300,
    nowSeconds = Math.floor(Date.now() / 1000),
  } = params;

  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return { valid: false, reason: 'Missing required webhook signature headers.' };
  }

  const ts = Number.parseInt(webhookTimestamp, 10);
  if (!Number.isFinite(ts)) {
    return { valid: false, reason: 'Invalid webhook-timestamp header.' };
  }

  if (Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return { valid: false, reason: 'Webhook timestamp outside replay tolerance window.' };
  }

  const secretBody = signingSecret.startsWith('whsec_')
    ? signingSecret.slice('whsec_'.length)
    : signingSecret;

  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(secretBody);
  } catch {
    return { valid: false, reason: 'Invalid webhook signing secret encoding.' };
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const macBuffer = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(signedContent),
  );
  const expectedBase64 = bytesToBase64(new Uint8Array(macBuffer));

  const candidates = webhookSignature
    .split(/\s+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    const commaIdx = candidate.indexOf(',');
    if (commaIdx === -1) continue;
    const version = candidate.slice(0, commaIdx);
    const sig = candidate.slice(commaIdx + 1);
    if (version === 'v1' && timingSafeEqual(expectedBase64, sig)) {
      return { valid: true };
    }
  }

  return { valid: false, reason: 'Webhook signature mismatch.' };
}

interface JwkKey {
  kid?: string;
  kty: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
}

const jwksCache = new Map<string, { keys: JwkKey[]; fetchedAt: number }>();

async function fetchJwks(teamDomain: string): Promise<JwkKey[]> {
  const normalizedDomain = teamDomain.replace(/\/+$/, '');
  const cached = jwksCache.get(normalizedDomain);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return cached.keys;
  }

  const res = await fetch(`${normalizedDomain}/cdn-cgi/access/certs`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access JWKS (${res.status})`);
  }
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(normalizedDomain, { keys, fetchedAt: Date.now() });
  return keys;
}

export const STUDIO_SESSION_COOKIE = 'kraken_studio_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function importSessionHmacKey(password: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`kraken-studio-session-v1:${password}`),
  );
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export function isPasswordAuthConfigured(env: Env): boolean {
  return isConfiguredSecret(env.STUDIO_PASSWORD);
}

export function isCloudflareAccessConfigured(env: Env): boolean {
  return isConfiguredSecret(env.CF_ACCESS_TEAM_DOMAIN) && isConfiguredSecret(env.CF_ACCESS_AUD);
}

export async function verifyStudioPassword(inputPassword: string, expectedPassword: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [inputHash, expectedHash] = await Promise.all([
    sha256Hex(enc.encode(inputPassword)),
    sha256Hex(enc.encode(expectedPassword)),
  ]);
  return timingSafeEqual(inputHash, expectedHash);
}

export async function createPasswordSessionToken(
  password: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload = JSON.stringify({
    sub: 'studio-owner',
    iat: nowSeconds,
    exp: nowSeconds + SESSION_TTL_SECONDS,
  });
  const payloadB64 = toBase64Url(new TextEncoder().encode(payload));
  const key = await importSessionHmacKey(password);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return `${payloadB64}.${sigB64}`;
}

export async function verifyPasswordSessionToken(
  token: string,
  password: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return false;

    const key = await importSessionHmacKey(password);
    const sigBytes = base64ToBytes(sigB64);
    const validSig = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as BufferSource,
      new TextEncoder().encode(payloadB64),
    );
    if (!validSig) return false;

    const parsed = JSON.parse(new TextDecoder().decode(base64ToBytes(payloadB64))) as {
      sub?: string;
      exp?: number;
    };
    if (parsed.sub !== 'studio-owner') return false;
    if (typeof parsed.exp !== 'number' || parsed.exp < nowSeconds) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildSessionSetCookieHeader(token: string, isHttps: boolean): string {
  const parts = [
    `${STUDIO_SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function buildSessionClearCookieHeader(isHttps: boolean): string {
  const parts = [
    `${STUDIO_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Authenticate a studio API request using:
 * 1) Signed `STUDIO_PASSWORD` session cookie (when `STUDIO_PASSWORD` secret is configured)
 * 2) Cloudflare Access JWT from `Cf-Access-Jwt-Assertion` / `CF_Authorization` (RS256 via JWKS)
 * 3) Local dev bypass strictly when `ENVIRONMENT=development` and `DEV_AUTH_BYPASS=true`
 * Fails closed whenever production mode is active or valid credentials are missing.
 */
export async function authenticateRequest(
  request: Request,
  env: Env,
): Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; error: string }> {
  const isDev = (env.ENVIRONMENT ?? 'development') === 'development';
  const allowDevBypass = isDev && env.DEV_AUTH_BYPASS === 'true';

  // 1. Check built-in password session cookie if STUDIO_PASSWORD is configured
  if (isPasswordAuthConfigured(env)) {
    const sessionToken = extractCookieValue(request.headers.get('cookie'), STUDIO_SESSION_COOKIE);
    if (sessionToken && (await verifyPasswordSessionToken(sessionToken, env.STUDIO_PASSWORD!.trim()))) {
      return {
        ok: true,
        user: {
          email: 'owner@kraken.studio',
          sub: 'studio-owner',
          authMode: 'password',
        },
      };
    }
  }

  // 2. Check Cloudflare Access JWT if present
  const token =
    request.headers.get('cf-access-jwt-assertion') ??
    extractCookieValue(request.headers.get('cookie'), 'CF_Authorization');

  if (!token) {
    if (allowDevBypass) {
      return {
        ok: true,
        user: {
          email: 'creator@local.studio',
          sub: 'dev-local-user',
          authMode: 'dev-bypass',
        },
      };
    }
    return {
      ok: false,
      status: 401,
      error: isPasswordAuthConfigured(env)
        ? 'Please sign in with your Studio password.'
        : 'Authentication required. Set STUDIO_PASSWORD or configure Cloudflare Access.',
    };
  }

  const teamDomain = isConfiguredSecret(env.CF_ACCESS_TEAM_DOMAIN)
    ? env.CF_ACCESS_TEAM_DOMAIN!.trim().replace(/\/+$/, '')
    : undefined;
  const expectedAud = isConfiguredSecret(env.CF_ACCESS_AUD)
    ? env.CF_ACCESS_AUD!.trim()
    : undefined;

  if (!teamDomain || !expectedAud) {
    if (allowDevBypass) {
      return {
        ok: true,
        user: {
          email: 'creator@local.studio',
          sub: 'dev-local-user',
          authMode: 'dev-bypass',
        },
      };
    }
    return {
      ok: false,
      status: 401,
      error: isPasswordAuthConfigured(env)
        ? 'Please sign in with your Studio password.'
        : 'Authentication is not configured on this Worker.',
    };
  }

  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return { ok: false, status: 401, error: 'Malformed Cloudflare Access JWT.' };
    }

    const headerJson = JSON.parse(new TextDecoder().decode(base64ToBytes(parts[0]))) as {
      alg?: string;
      kid?: string;
    };
    const payloadJson = JSON.parse(new TextDecoder().decode(base64ToBytes(parts[1]))) as {
      iss?: string;
      aud?: string | string[];
      exp?: number;
      nbf?: number;
      email?: string;
      sub?: string;
    };

    if (headerJson.alg !== 'RS256') {
      return { ok: false, status: 401, error: 'Unsupported JWT signing algorithm.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payloadJson.exp !== 'number' || payloadJson.exp < nowSec) {
      return { ok: false, status: 401, error: 'Cloudflare Access session expired.' };
    }
    if (typeof payloadJson.nbf === 'number' && payloadJson.nbf > nowSec + 60) {
      return { ok: false, status: 401, error: 'Cloudflare Access token not yet valid.' };
    }
    if (payloadJson.iss?.replace(/\/+$/, '') !== teamDomain) {
      return { ok: false, status: 401, error: 'Invalid Cloudflare Access token issuer.' };
    }

    const audList = Array.isArray(payloadJson.aud)
      ? payloadJson.aud
      : payloadJson.aud
        ? [payloadJson.aud]
        : [];
    if (!audList.includes(expectedAud)) {
      return { ok: false, status: 401, error: 'Invalid Cloudflare Access token audience.' };
    }

    const keys = await fetchJwks(teamDomain);
    const matchingKey = keys.find((k) => !headerJson.kid || k.kid === headerJson.kid);
    if (!matchingKey) {
      return { ok: false, status: 401, error: 'Signing key not found in Cloudflare Access JWKS.' };
    }

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      matchingKey as JsonWebKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );

    const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signature = base64ToBytes(parts[2]);

    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signature as BufferSource,
      signingInput,
    );

    if (!verified) {
      return { ok: false, status: 401, error: 'Invalid Cloudflare Access JWT signature.' };
    }

    return {
      ok: true,
      user: {
        email: payloadJson.email || 'authenticated@cloudflare-access',
        sub: payloadJson.sub || 'cf-access-user',
        authMode: 'cloudflare-access',
      },
    };
  } catch {
    return { ok: false, status: 401, error: 'Failed to verify Cloudflare Access JWT.' };
  }
}

function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) {
      return rest.join('=');
    }
  }
  return null;
}

export async function checkRateLimit(
  db: D1Database,
  bucketKey: string,
  limit: number,
  windowMs: number,
): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT count, window_start_ms FROM rate_limit_buckets WHERE bucket_key = ?')
    .bind(bucketKey)
    .first<{ count: number; window_start_ms: number }>();

  if (!row || now - row.window_start_ms >= windowMs) {
    await db
      .prepare(
        'INSERT INTO rate_limit_buckets (bucket_key, count, window_start_ms) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET count = 1, window_start_ms = excluded.window_start_ms',
      )
      .bind(bucketKey, now)
      .run();
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSec: 0 };
  }

  if (row.count >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((row.window_start_ms + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  const nextCount = row.count + 1;
  await db
    .prepare('UPDATE rate_limit_buckets SET count = ? WHERE bucket_key = ?')
    .bind(nextCount, bucketKey)
    .run();

  return { allowed: true, remaining: Math.max(0, limit - nextCount), retryAfterSec: 0 };
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function redactSecrets(message: string): string {
  return message
    .replace(/r8_[a-zA-Z0-9_-]{10,}/g, '[REDACTED_REPLICATE_TOKEN]')
    .replace(/whsec_[a-zA-Z0-9+/=_-]{8,}/g, '[REDACTED_WEBHOOK_SECRET]')
    .replace(/\b\d{8,12}:[A-Za-z0-9_-]{25,}\b/g, '[REDACTED_TELEGRAM_TOKEN]');
}
