import { describe, expect, it } from 'vitest';
import {
  STUDIO_SESSION_COOKIE,
  authenticateRequest,
  createPasswordSessionToken,
  isAllowedReplicateMediaUrl,
  isMockModeEnabled,
  redactSecrets,
  validateUploadedFile,
  verifyPasswordSessionToken,
  verifyReplicateWebhook,
  verifyStudioPassword,
} from '../src/worker/lib/security';
import type { Env } from '../src/worker/types';

async function signReplicatePayload(
  webhookId: string,
  webhookTimestamp: string,
  rawBody: string,
  signingSecret: string,
): Promise<string> {
  const secretBody = signingSecret.replace(/^whsec_/, '');
  const keyBytes = Uint8Array.from(atob(secretBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${webhookId}.${webhookTimestamp}.${rawBody}`),
  );
  const b64 = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return `v1,${b64}`;
}

describe('verifyReplicateWebhook', () => {
  const secret = 'whsec_QzJGVnNCUUloclNjQ2hsUUlNVitiNXNTWXNwb2I3b0Q=';
  const nowSec = 1764600000;
  const rawBody = JSON.stringify({ id: 'pred_123', status: 'succeeded' });

  it('accepts a valid HMAC-SHA256 signed webhook within timestamp tolerance', async () => {
    const sig = await signReplicatePayload('msg_001', String(nowSec - 10), rawBody, secret);
    const res = await verifyReplicateWebhook({
      webhookId: 'msg_001',
      webhookTimestamp: String(nowSec - 10),
      webhookSignature: `v1,invalidSig== ${sig}`,
      rawBody,
      signingSecret: secret,
      nowSeconds: nowSec,
    });
    expect(res.valid).toBe(true);
  });

  it('rejects tampered payloads', async () => {
    const sig = await signReplicatePayload('msg_002', String(nowSec), rawBody, secret);
    const res = await verifyReplicateWebhook({
      webhookId: 'msg_002',
      webhookTimestamp: String(nowSec),
      webhookSignature: sig,
      rawBody: rawBody.replace('succeeded', 'failed'),
      signingSecret: secret,
      nowSeconds: nowSec,
    });
    expect(res.valid).toBe(false);
  });

  it('rejects replay attacks outside timestamp tolerance', async () => {
    const oldTs = String(nowSec - 900);
    const sig = await signReplicatePayload('msg_003', oldTs, rawBody, secret);
    const res = await verifyReplicateWebhook({
      webhookId: 'msg_003',
      webhookTimestamp: oldTs,
      webhookSignature: sig,
      rawBody,
      signingSecret: secret,
      nowSeconds: nowSec,
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('tolerance');
  });
});

describe('SSRF & Upload Safety', () => {
  it('allows only HTTPS replicate delivery hosts', () => {
    expect(isAllowedReplicateMediaUrl('https://replicate.delivery/pbxt/abc/out.png')).toBe(true);
    expect(isAllowedReplicateMediaUrl('https://pbxt.replicate.delivery/xyz/video.mp4')).toBe(true);
    expect(isAllowedReplicateMediaUrl('http://replicate.delivery/insecure.png')).toBe(false);
    expect(isAllowedReplicateMediaUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedReplicateMediaUrl('https://replicate.delivery.evil.com/out.png')).toBe(false);
  });

  it('validates uploaded PNG magic bytes and blocks spoofed/unsupported uploads', () => {
    const validPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const okRes = validateUploadedFile(validPng, 'image/png', 'ref.png');
    expect(okRes.ok).toBe(true);

    // Executable/HTML masquerading as PNG
    const fakeHtml = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const badRes = validateUploadedFile(fakeHtml, 'text/html', 'bad.html');
    expect(badRes.ok).toBe(false);
  });

  it('redacts Replicate, Webhook, and Telegram credentials from logs', () => {
    const leaked =
      'Token r8_abc1234567890xyz failed with whsec_ABCDEF12345678 and bot 123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';
    const cleaned = redactSecrets(leaked);
    expect(cleaned).not.toContain('r8_abc1234567890xyz');
    expect(cleaned).not.toContain('whsec_ABCDEF12345678');
    expect(cleaned).not.toContain('123456789:AAHdq');
  });
});

describe('Cloudflare Access fail-closed auth', () => {
  it('rejects unauthenticated requests in production even if DEV_AUTH_BYPASS is set', async () => {
    const req = new Request('https://studio.kbkcompanies.com/api/models');
    const fakeEnv = {
      ENVIRONMENT: 'production',
      DEV_AUTH_BYPASS: 'true',
    } as unknown as Env;
    const res = await authenticateRequest(req, fakeEnv);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(401);
    }
  });

  it('permits local dev bypass strictly when ENVIRONMENT=development and DEV_AUTH_BYPASS=true', async () => {
    const req = new Request('http://localhost:5173/api/models');
    const fakeEnv = {
      ENVIRONMENT: 'development',
      DEV_AUTH_BYPASS: 'true',
    } as unknown as Env;
    const res = await authenticateRequest(req, fakeEnv);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.user.authMode).toBe('dev-bypass');
    }
  });
});

describe('Built-in STUDIO_PASSWORD authentication & placeholders', () => {
  it('verifies passwords in constant time and validates signed session cookies', async () => {
    const pw = 'super-secret-studio-pass!';
    expect(await verifyStudioPassword(pw, pw)).toBe(true);
    expect(await verifyStudioPassword('wrong-pass', pw)).toBe(false);

    const token = await createPasswordSessionToken(pw);
    expect(await verifyPasswordSessionToken(token, pw)).toBe(true);
    expect(await verifyPasswordSessionToken(token, 'rotated-password')).toBe(false);

    const fakeEnv = {
      ENVIRONMENT: 'production',
      STUDIO_PASSWORD: pw,
    } as unknown as Env;

    const authedReq = new Request('https://ai-content-creation-hub.example.workers.dev/api/models', {
      headers: { cookie: `${STUDIO_SESSION_COOKIE}=${token}` },
    });
    const okRes = await authenticateRequest(authedReq, fakeEnv);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.user.authMode).toBe('password');
    }

    const unauthReq = new Request('https://ai-content-creation-hub.example.workers.dev/api/models');
    const failRes = await authenticateRequest(unauthReq, fakeEnv);
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.status).toBe(401);
    }
  });

  it('treats REPLACE_ME placeholders as unconfigured Demo Mode', () => {
    expect(
      isMockModeEnabled({ REPLICATE_API_TOKEN: 'REPLACE_ME' } as unknown as Env),
    ).toBe(true);
    expect(
      isMockModeEnabled({ REPLICATE_API_TOKEN: 'r8_live_real_token' } as unknown as Env),
    ).toBe(false);
  });
});
