import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../db.js';
import { signToken, setAuthCookie, clearAuthCookie, requireAuth } from '../middleware/auth.js';

const router = Router();

const phoneSchema = z.string().trim().min(7, 'enter a valid phone number').max(20)
  .regex(/^[0-9+\-\s()]+$/, 'enter a valid phone number');
const addressSchema = z.string().trim().min(5, 'enter your delivery address').max(500);

const signupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(8),
  phone: phoneSchema,
  address: addressSchema,
  role: z.enum(['buyer', 'admin']).default('buyer'),
});

router.post('/signup', async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const { name, email, password, phone, address, role } = parsed.data;
  try {
    const hash = await bcrypt.hash(password, 10);
    const [r] = await pool.query(
      'INSERT INTO users (name,email,password_hash,role,phone,address) VALUES (?,?,?,?,?,?)',
      [name, email, hash, role, phone, address]
    ) as any;
    const user = { id: r.insertId, name, email, role, phone, address };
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
  const [rows] = await pool.query('SELECT id,name,email,password_hash,role,phone,address FROM users WHERE email = ?', [email]);
  const u = (rows as any[])[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    res.status(401).json({ error: 'invalid credentials' }); return;
  }
  const user = { id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, address: u.address };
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

// Customer profile: email is read-only. Customers may update their name, phone,
// delivery address and (optionally) their password.
const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  phone: phoneSchema.optional(),
  address: addressSchema.optional(),
  current_password: z.string().optional(),
  new_password: z.string().min(8, 'password must be at least 8 characters').max(72).optional(),
});

router.put('/profile', requireAuth, async (req, res) => {
  if (typeof req.body?.email === 'string' && req.body.email.trim().toLowerCase() !== req.user!.email.toLowerCase()) {
    res.status(400).json({ error: 'email cannot be changed' });
    return;
  }
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const d = parsed.data;
  if (!d.name && !d.phone && !d.address && !d.new_password) {
    res.status(400).json({ error: 'nothing to update' });
    return;
  }
  const fields: string[] = [];
  const vals: any[] = [];
  if (d.name !== undefined) { fields.push('name = ?'); vals.push(d.name); }
  if (d.phone !== undefined) { fields.push('phone = ?'); vals.push(d.phone); }
  if (d.address !== undefined) { fields.push('address = ?'); vals.push(d.address); }
  if (d.new_password !== undefined) {
    if (!d.current_password) {
      res.status(400).json({ error: 'current password is required to set a new password' });
      return;
    }
    const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user!.id]);
    const u = (rows as any[])[0];
    if (!u || !(await bcrypt.compare(d.current_password, u.password_hash))) {
      res.status(400).json({ error: 'current password is incorrect' });
      return;
    }
    fields.push('password_hash = ?');
    vals.push(await bcrypt.hash(d.new_password, 10));
  }
  try {
    vals.push(req.user!.id);
    await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, vals);
    const [rows] = await pool.query('SELECT id,name,email,role,phone,address FROM users WHERE id = ?', [req.user!.id]);
    const user = (rows as any[])[0];
    // Keep the cookie token in sync with the new name.
    setAuthCookie(res, signToken(user));
    res.json({ user });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'profile update failed' });
  }
});

export default router;
