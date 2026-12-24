import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { env } from './env.js';
import { queryOne } from './db.js';

export const AUTH_COOKIE_NAME = 'menubase_session';

export interface AuthUser {
  id: string;
  email: string;
  ownerName: string;
  kitchenName: string;
  currency: string;
  planTier: string;
  role: 'owner' | 'manager' | 'staff';
  autoSync: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(userId: string, tokenVersion = 0): string {
  return jwt.sign({ sub: userId, ver: tokenVersion }, env.JWT_SECRET, { expiresIn: '24h' });
}

export function verifyToken(token: string): { sub: string; ver: number } | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === 'object' && decoded !== null && typeof decoded.sub === 'string') {
      return {
        sub: decoded.sub,
        ver: typeof (decoded as { ver?: unknown }).ver === 'number' ? (decoded as { ver: number }).ver : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  });
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

interface UserRow {
  id: string;
  email: string;
  owner_name: string;
  kitchen_name: string;
  currency: string;
  plan_tier: string;
  role?: 'owner' | 'manager' | 'staff';
  auto_sync: number;
  token_version?: number;
  created_at: string;
  updated_at: string;
}

export function mapUserRow(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    ownerName: row.owner_name,
    kitchenName: row.kitchen_name,
    currency: row.currency,
    planTier: row.plan_tier,
    role: row.role ?? 'owner',
    autoSync: Boolean(row.auto_sync),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getUserById(userId: string): AuthUser | null {
  const row = queryOne<UserRow>(
    `SELECT id, email, owner_name, kitchen_name, currency, plan_tier, role, auto_sync, created_at, updated_at
     FROM users WHERE id = ?`,
    [userId]
  );
  return row ? mapUserRow(row) : null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  let token = '';
  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    token = readCookie(req, AUTH_COOKIE_NAME) || '';
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const row = queryOne<UserRow>(
    `SELECT id, email, owner_name, kitchen_name, currency, plan_tier, role, auto_sync, token_version, created_at, updated_at
     FROM users WHERE id = ?`,
    [payload.sub]
  );
  if (!row || Number(row.token_version ?? 0) !== payload.ver) {
    res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
    return;
  }

  req.user = mapUserRow(row);
  next();
}

export function requireRole(...allowedRoles: Array<'owner' | 'manager' | 'staff'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const role = req.user?.role ?? 'owner';
    if (!allowedRoles.includes(role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}
