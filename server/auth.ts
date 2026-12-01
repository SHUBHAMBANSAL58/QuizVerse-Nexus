import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db';
import type { ExplanationStyle, UserRole } from '../src/types/quiz';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  xp: number;
  streakDays: number;
  locale: string;
  timezone: string;
  preferredExplanationStyle: ExplanationStyle;
  createdAt: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authSource?: 'bearer' | 'cookie';
}

export const SESSION_COOKIE_NAME = 'qvn_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const expiresAt = expires.toISOString();
  db.prepare(`
    INSERT INTO sessions (token, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(token, userId, expiresAt, now.toISOString());
  return { token, expiresAt };
}

export function parseCookieToken(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function resolveSessionUser(token: string): AuthUser | null {
  if (!token) return null;
  const row = db
    .prepare(`
      SELECT u.id, u.name, u.email, u.role, u.xp, u.streak_days as streakDays,
             u.locale, u.timezone, u.preferred_explanation_style as preferredExplanationStyle,
             u.created_at as createdAt, s.expires_at as expiresAt
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `)
    .get(token) as (AuthUser & { expiresAt: string }) | undefined;

  if (!row) return null;
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    xp: row.xp,
    streakDays: row.streakDays,
    locale: row.locale,
    timezone: row.timezone,
    preferredExplanationStyle: (row.preferredExplanationStyle || 'detailed') as ExplanationStyle,
    createdAt: row.createdAt,
  };
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = resolveSessionUser(token);
    if (user) {
      req.user = user;
      req.authSource = 'bearer';
      return next();
    }
  }

  const cookieToken = parseCookieToken(req);
  if (cookieToken) {
    const user = resolveSessionUser(cookieToken);
    if (user) {
      req.user = user;
      req.authSource = 'cookie';
    }
  }
  next();
}

export function verifyCookieCsrf(req: AuthedRequest, res: Response, next: NextFunction) {
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  if (mutating && req.authSource === 'cookie') {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
    const hasCustomHeader = Boolean(req.headers['x-requested-with']);
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host && !hasCustomHeader) {
          return res.status(403).json({ error: 'Origin verification failed.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid request origin.' });
      }
    } else if (!hasCustomHeader) {
      return res.status(403).json({ error: 'Missing request verification header.' });
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.user.role) && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Insufficient role permissions.' });
    }
    next();
  };
}

export function logAudit(
  actorId: string | null,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown> = {},
) {
  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    actorId,
    action,
    targetType,
    targetId,
    JSON.stringify(details),
    new Date().toISOString(),
  );
}

const rateBuckets = new Map<string, number[]>();

export function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const windowStart = now - windowMs;
    const recent = (rateBuckets.get(key) || []).filter((ts) => ts > windowStart);
    if (recent.length >= maxRequests) {
      return res.status(429).json({
        error: 'Rate limit exceeded. Please wait briefly before retrying.',
      });
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    next();
  };
}

export function isAdminClaimed(): boolean {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
    return true;
  }
  const setting = db
    .prepare("SELECT value FROM system_settings WHERE key = 'admin_claimed_hash'")
    .get() as { value: string } | undefined;
  if (setting && setting.value) return true;
  const adminCount = (
    db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'").get() as { cnt: number }
  ).cnt;
  return adminCount > 0;
}
