import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', requireAuth, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT ci.id, ci.qty, p.id AS product_id, p.title, p.image_url, p.listing_type,
            COALESCE(p.price_cents, p.starting_price_cents) AS unit_price_cents, p.stock
     FROM cart_items ci JOIN products p ON p.id=ci.product_id
     WHERE ci.user_id = ?`, [req.user!.id]);
  res.json({ items: rows });
});

router.post('/', requireAuth, async (req, res) => {
  const p = z.object({ product_id: z.number().int(), qty: z.number().int().min(1).default(1) }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const { product_id, qty } = p.data;
  // upsert
  await pool.query(
    `INSERT INTO cart_items (user_id, product_id, qty) VALUES (?,?,?)
     ON DUPLICATE KEY UPDATE qty = qty + VALUES(qty)`, [req.user!.id, product_id, qty]);
  res.json({ ok: true });
});

router.put('/:id', requireAuth, async (req, res) => {
  const p = z.object({ qty: z.number().int().min(1) }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  await pool.query('UPDATE cart_items SET qty=? WHERE id=? AND user_id=?', [p.data.qty, req.params.id, req.user!.id]);
  res.json({ ok: true });
});

router.delete('/:id', requireAuth, async (req, res) => {
  await pool.query('DELETE FROM cart_items WHERE id=? AND user_id=?', [req.params.id, req.user!.id]);
  res.json({ ok: true });
});

export default router;