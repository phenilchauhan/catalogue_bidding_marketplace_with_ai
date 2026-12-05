import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../db.js';
import { signToken, setAuthCookie, clearAuthCookie, requireAuth } from '../middleware/auth.js';

const router = Router();

const signupSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(['buyer', 'admin']).default('buyer'),
});

router.post('/signup', async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const { name, email, password, role } = parsed.data;
  try {
    const hash = await bcrypt.hash(password, 10);
    const [r] = await pool.query('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)', [name, email, hash, role]) as any;
    const user = { id: r.insertId, name, email, role };
    setAuthCookie(res, signToken(user));
    res.status(201).json({ user });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') { res.status(409).json({ error: 'email already registered' }); return; }
    res.status(500).json({ error: 'signup failed' });
  }
});

const loginSchema = z.object({ email: z.string().email(), password: z.string() });

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const { email, password } = parsed.data;
  const [rows] = await pool.query('SELECT id,name,email,password_hash,role FROM users WHERE email = ?', [email]);
  const u = (rows as any[])[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    res.status(401).json({ error: 'invalid credentials' }); return;
  }
  const user = { id: u.id, name: u.name, email: u.email, role: u.role };
  setAuthCookie(res, signToken(user));
  res.json({ user });
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;