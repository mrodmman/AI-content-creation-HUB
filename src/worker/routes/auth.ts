import { Hono } from 'hono';
import { z } from 'zod';
import type { AuthStatus } from '../../shared/types';
import {
  authenticateRequest,
  buildSessionClearCookieHeader,
  buildSessionSetCookieHeader,
  checkRateLimit,
  createPasswordSessionToken,
  isCloudflareAccessConfigured,
  isPasswordAuthConfigured,
  verifyStudioPassword,
} from '../lib/security';
import type { AppEnv } from '../types';

const loginSchema = z.object({
  password: z.string().min(1, 'Password is required.').max(256),
});

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/status', async (c) => {
  const auth = await authenticateRequest(c.req.raw, c.env);
  const status: AuthStatus = {
    authenticated: auth.ok,
    authMode: auth.ok ? auth.user.authMode : null,
    passwordConfigured: isPasswordAuthConfigured(c.env),
    accessConfigured: isCloudflareAccessConfigured(c.env),
    userEmail: auth.ok ? auth.user.email : undefined,
  };
  return c.json(status);
});

authRoutes.post('/login', async (c) => {
  if (!isPasswordAuthConfigured(c.env)) {
    return c.json(
      { error: 'STUDIO_PASSWORD secret is not configured on this Worker yet.' },
      503,
    );
  }

  // Rate limit login attempts per IP when DB is ready
  const ip =
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';
  try {
    const rl = await checkRateLimit(c.env.DB, `auth-login:${ip}`, 10, 5 * 60_000);
    if (!rl.allowed) {
      return c.json(
        { error: `Too many login attempts. Retry in ${rl.retryAfterSec}s.` },
        429,
      );
    }
  } catch {
    // Allow login even before D1 migrations have been applied
  }

  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Please enter your Studio password.' }, 400);
  }

  const expected = c.env.STUDIO_PASSWORD!.trim();
  const valid = await verifyStudioPassword(parsed.data.password, expected);
  if (!valid) {
    return c.json({ error: 'Incorrect password. Please try again.' }, 401);
  }

  const token = await createPasswordSessionToken(expected);
  const isHttps = new URL(c.req.url).protocol === 'https:';
  c.header('Set-Cookie', buildSessionSetCookieHeader(token, isHttps));

  return c.json({
    ok: true,
    user: {
      email: 'owner@kraken.studio',
      authMode: 'password' as const,
    },
  });
});

authRoutes.post('/logout', (c) => {
  const isHttps = new URL(c.req.url).protocol === 'https:';
  c.header('Set-Cookie', buildSessionClearCookieHeader(isHttps));
  return c.json({ ok: true });
});
