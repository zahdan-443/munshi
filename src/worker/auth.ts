import type { Context, MiddlewareHandler, Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from './env';

export const SESSION_COOKIE = 'munshi_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const withPadding = padded + '='.repeat((4 - (padded.length % 4)) % 4);
  const binary = atob(withPadding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(signature));
}

export function constantTimeEqual(a: string, b: string): boolean {
  const max = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < max; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function createSessionToken(secret: string, ttlMs = SESSION_TTL_MS): Promise<string> {
  const payload = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify({ exp: Date.now() + ttlMs })),
  );
  const signature = await hmac(secret, payload);
  return `${payload}.${signature}`;
}

export async function verifySessionToken(token: string, secret: string): Promise<boolean> {
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = await hmac(secret, payload);
  if (!constantTimeEqual(signature, expected)) return false;
  try {
    const decoded = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as { exp?: number };
    return typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function sessionSecret(env: Env): string | null {
  return env.SESSION_SECRET && env.SESSION_SECRET.length >= 16 ? env.SESSION_SECRET : null;
}

export function isSecureRequest(c: Context): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function isAuthenticated(c: Context<{ Bindings: Env }>): Promise<boolean> {
  const secret = sessionSecret(c.env);
  if (!secret) return false;
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return false;
  return verifySessionToken(token, secret);
}

export const requireAuth: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  if (!(await isAuthenticated(c))) {
    return c.json({ error: 'unauthorized', message: 'Please sign in to Munshi.' }, 401);
  }
  return next();
};

// Basic in-isolate throttle for failed passcode attempts.
const MAX_FAILURES = 8;
const LOCK_MS = 5 * 60 * 1000;
const failures = new Map<string, { count: number; resetAt: number }>();

function clientKey(c: Context<{ Bindings: Env }>): string {
  return c.req.header('CF-Connecting-IP') || 'local';
}

function isLocked(key: string): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(key: string): void {
  const existing = failures.get(key);
  if (!existing || Date.now() > existing.resetAt) {
    failures.set(key, { count: 1, resetAt: Date.now() + LOCK_MS });
    return;
  }
  existing.count += 1;
}

export async function handleLogin(c: Context<{ Bindings: Env }>): Promise<Response> {
  const passcode = c.env.MUNSHI_PASSCODE;
  const secret = sessionSecret(c.env);
  if (!passcode || !secret) {
    return c.json(
      {
        error: 'not_configured',
        message:
          'Munshi is not configured yet. Set MUNSHI_PASSCODE and SESSION_SECRET in Cloudflare secrets.',
      },
      503,
    );
  }

  const key = clientKey(c);
  if (isLocked(key)) {
    return c.json(
      { error: 'too_many_attempts', message: 'Too many attempts. Please wait 5 minutes and try again.' },
      429,
    );
  }

  let body: { passcode?: unknown };
  try {
    body = (await c.req.json()) as { passcode?: unknown };
  } catch {
    return c.json({ error: 'bad_request', message: 'Invalid request.' }, 400);
  }

  const supplied = typeof body.passcode === 'string' ? body.passcode : '';
  if (!supplied || !constantTimeEqual(supplied, passcode)) {
    recordFailure(key);
    return c.json({ error: 'invalid_passcode', message: 'That passcode is not correct.' }, 401);
  }

  failures.delete(key);
  const token = await createSessionToken(secret);
  setSessionCookie(c, token);
  return c.json({ ok: true });
}

export function handleLogout(c: Context): Response {
  clearSessionCookie(c);
  return c.json({ ok: true });
}

export async function handleSession(c: Context<{ Bindings: Env }>): Promise<Response> {
  return c.json({
    authenticated: await isAuthenticated(c),
    configured: Boolean(sessionSecret(c.env) && c.env.MUNSHI_PASSCODE),
    aiConfigured: Boolean(c.env.GEMINI_API_KEY),
  });
}

export type AuthContext = Context<{ Bindings: Env }>;
export type NextFn = Next;
