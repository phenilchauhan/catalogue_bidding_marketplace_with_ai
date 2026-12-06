import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { pool } from '../db.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'buyer' | 'admin';
  phone: string | null;
  address: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ sub: user.id, role: user.role, name: user.name, email: user.email }, config.auth.jwtSecret, {
    expiresIn: config.auth.tokenTtlSeconds,
  });
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(config.auth.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: config.auth.tokenTtlSeconds * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(config.auth.cookieName, { path: '/' });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[config.auth.cookieName] || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined);
    if (!token) { res.status(401).json({ error: 'not authenticated' }); return; }
    const payload = jwt.verify(token, config.auth.jwtSecret) as any;
    const [rows] = await pool.query('SELECT id,name,email,role,phone,address FROM users WHERE id = ?', [payload.sub]);
    const u = (rows as any[])[0];
    if (!u) { res.status(401).json({ error: 'user not found' }); return; }
    req.user = { id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, address: u.address };
    next();
  } catch {
    res.status(401).json({ error: 'invalid token' });
  }
}

export function requireRole(...roles: Array<'buyer' | 'admin'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    next();
  };
}