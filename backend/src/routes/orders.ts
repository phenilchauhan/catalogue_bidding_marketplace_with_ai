import { Router } from 'express';
import { z } from 'zod';
import { withTransaction } from '../db.js';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// My wins: auctions where I'm winner and not yet paid
router.get('/wins', requireAuth, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.id, p.title, p.image_url, p.current_bid_cents, p.ends_at
     FROM products p WHERE p.winner_id = ? AND p.status IN ('sold','ended')`, [req.user!.id]);
  // exclude already paid
  const [paid] = await pool.query('SELECT win_product_id FROM orders WHERE user_id = ? AND win_product_id IS NOT NULL', [req.user!.id]);
  const paidSet = new Set((paid as any[]).map((r) => r.win_product_id));
  const wins = (rows as any[]).filter((r) => !paidSet.has(r.id));
  res.json({ wins });
});

router.get('/', requireAuth, async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id,status,total_cents,payment_ref,win_product_id,created_at,paid_at FROM orders WHERE user_id=? ORDER BY created_at DESC',
    [req.user!.id]);
  const orders = [];
  for (const o of rows as any[]) {
    const [items] = await pool.query('SELECT * FROM order_items WHERE order_id=?', [o.id]);
    orders.push({ ...o, items });
  }
  res.json({ orders });
});

// Checkout cart -> order pending_payment
router.post('/checkout', requireAuth, async (req, res) => {
  try {
    const orderId = await withTransaction(async (conn) => {
      const [cart] = await conn.query(
        `SELECT ci.product_id, ci.qty, p.stock, p.title,
                COALESCE(p.price_cents, p.starting_price_cents) AS unit_price_cents, p.listing_type
         FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.user_id=? FOR UPDATE`,
        [req.user!.id]);
      const items = cart as any[];
      if (items.length === 0) throw new Error('cart empty');
      // stock check
      for (const it of items) {
        if (it.qty > it.stock) throw new Error(`insufficient stock for ${it.title}`);
        const isBuyable = it.listing_type === 'fixed' || (it.listing_type === 'auction' && it.unit_price_cents > 0);
        if (!isBuyable) throw new Error('cart contains non-purchasable item');
      }
      let total = 0;
      for (const it of items) total += it.unit_price_cents * it.qty;
      const [or] = await conn.query(
        'INSERT INTO orders (user_id,status,total_cents) VALUES (?,?,?)',
        [req.user!.id, 'pending_payment', total]) as any;
      const orderId = or.insertId;
      for (const it of items) {
        await conn.query(
          'INSERT INTO order_items (order_id,product_id,title_snapshot,unit_price_cents,qty) VALUES (?,?,?,?,?)',
          [orderId, it.product_id, it.title, it.unit_price_cents, it.qty]);
      }
      await conn.query('DELETE FROM cart_items WHERE user_id=?', [req.user!.id]);
      return orderId;
    });
    res.status(201).json({ orderId });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'checkout failed' });
  }
});

// Pay for order (mocked) or win
router.post('/:id/pay', requireAuth, async (req, res) => {
  const orderId = Number(req.params.id);
  try {
    await withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM orders WHERE id=? AND user_id=? FOR UPDATE', [orderId, req.user!.id]);
      const o = (rows as any[])[0];
      if (!o) throw new Error('order not found');
      if (o.status !== 'pending_payment') throw new Error('not payable');
      // decrement stock for order items
      const [items] = await conn.query('SELECT * FROM order_items WHERE order_id=?', [orderId]);
      for (const it of items as any[]) {
        const [r] = await conn.query('UPDATE products SET stock = stock - ? WHERE id=? AND stock >= ?', [it.qty, it.product_id, it.qty]) as any;
        if (r.affectedRows === 0) throw new Error('stock changed, cannot fulfill');
        await conn.query("UPDATE products SET status='sold', winner_id=? WHERE id=? AND listing_type='auction' AND status='active'", [req.user!.id, it.product_id]);
      }
      // if win_product_id, mark product sold (already)
      const ref = 'MOCK-' + Math.random().toString(36).slice(2, 10).toUpperCase();
      await conn.query('UPDATE orders SET status=?, payment_ref=?, paid_at=UTC_TIMESTAMP(3) WHERE id=?', ['paid', ref, orderId]);
    });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'payment failed' });
  }
});

// Buy-now / pay for won auction: create order with win_product_id
router.post('/pay-win/:productId', requireAuth, async (req, res) => {
  const productId = Number(req.params.productId);
  try {
    const orderId = await withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM products WHERE id=? FOR UPDATE', [productId]);
      const p = (rows as any[])[0];
      if (!p || p.winner_id !== req.user!.id) throw new Error('not your win');
      // unique win_product_id guard
      const [existing] = await conn.query('SELECT id FROM orders WHERE win_product_id=?', [productId]);
      if ((existing as any[]).length) throw new Error('already paid');
      const amount = p.current_bid_cents;
      const [or] = await conn.query(
        'INSERT INTO orders (user_id,status,total_cents,win_product_id) VALUES (?,?,?,?)',
        [req.user!.id, 'pending_payment', amount, productId]) as any;
      const orderId = or.insertId;
      await conn.query(
        'INSERT INTO order_items (order_id,product_id,title_snapshot,unit_price_cents,qty) VALUES (?,?,?,?,?)',
        [orderId, productId, p.title, amount, 1]);
      return orderId;
    });
    res.status(201).json({ orderId });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'failed' });
  }
});

export default router;