import { Router } from 'express';
import { z } from 'zod';
import { withTransaction } from '../db.js';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { emitAuctionClosed } from '../realtime.js';

const router = Router();

// Wins: buyer sees own; admin sees all winners. History comes from the
// permanent auction_wins table, plus any live product winner that has not been
// recorded yet, so re-activating a product never hides an old win.
router.get('/wins', requireAuth, async (req, res) => {
  const isAdmin = req.user!.role === 'admin';
  const winFilter = isAdmin ? '' : 'AND w.user_id = ?';
  const productFilter = isAdmin ? '' : 'AND p.winner_id = ?';
  // An auction whose clock ran out while the admin has not closed it yet is a
  // provisional win: the top bidder sees "You have won — Pay now" right away.
  // Bidding itself stays open until the admin ends the listing.
  const bidderFilter = isAdmin ? '' : 'AND p.current_bidder_id = ?';
  const [rows] = await pool.query(
    `SELECT x.id, x.user_id, x.amount_cents, x.won_at, x.title, x.image_url, x.ends_at,
            x.product_status, x.winner_id, x.winner_name, x.winner_email, x.provisional
     FROM (
       SELECT w.product_id AS id, w.user_id, w.amount_cents, w.won_at,
              p.title, p.image_url, p.ends_at, p.status AS product_status, p.winner_id,
              u.name AS winner_name, u.email AS winner_email, 0 AS provisional
       FROM auction_wins w
       JOIN products p ON p.id = w.product_id
       JOIN users u ON u.id = w.user_id
       WHERE 1=1 ${winFilter}
       UNION ALL
       SELECT p.id, p.winner_id, COALESCE(p.current_bid_cents, p.starting_price_cents, 0),
              COALESCE(p.ends_at, p.updated_at),
              p.title, p.image_url, p.ends_at, p.status, p.winner_id, u.name, u.email, 0 AS provisional
       FROM products p
       JOIN users u ON u.id = p.winner_id
       WHERE p.winner_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM auction_wins w2 WHERE w2.product_id = p.id AND w2.user_id = p.winner_id
         )
         ${productFilter}
       UNION ALL
       SELECT p.id, p.current_bidder_id, p.current_bid_cents,
              p.ends_at, p.title, p.image_url, p.ends_at, p.status, p.current_bidder_id,
              u.name, u.email, 1 AS provisional
       FROM products p
       JOIN users u ON u.id = p.current_bidder_id
       WHERE p.listing_type = 'auction'
         AND p.status = 'active'
         AND p.winner_id IS NULL
         AND p.ends_at IS NOT NULL AND p.ends_at <= UTC_TIMESTAMP(3)
         AND p.current_bidder_id IS NOT NULL
         AND p.current_bid_cents > 0
         AND (p.reserve_price_cents IS NULL OR p.current_bid_cents >= p.reserve_price_cents)
         AND NOT EXISTS (
           SELECT 1 FROM auction_wins w3 WHERE w3.product_id = p.id AND w3.user_id = p.current_bidder_id
         )
         ${bidderFilter}
     ) x
     ORDER BY x.won_at DESC`,
    isAdmin ? [] : [req.user!.id, req.user!.id, req.user!.id]
  );
  const orderSql = `SELECT id, win_product_id, user_id, status, payment_ref, payment_method
                    FROM orders WHERE win_product_id IS NOT NULL`;
  const [orderRows] = isAdmin
    ? await pool.query(orderSql)
    : await pool.query(`${orderSql} AND user_id = ?`, [req.user!.id]);
  // Match an order to the exact winner it belongs to, so a re-sold product does
  // not mark an older winner's record as paid.
  const orderMap = new Map((orderRows as any[]).map((o: any) => [`${o.win_product_id}:${o.user_id}`, o]));
  const wins = (rows as any[]).map((r: any) => {
    const o = orderMap.get(`${r.id}:${r.user_id}`);
    return {
      ...r,
      current_bid_cents: r.amount_cents,
      paid: !!o && o.status === 'paid',
      orderId: o?.id ?? null,
      order_status: o?.status ?? null,
      payment_ref: o?.payment_ref ?? null,
      payment_method: o?.payment_method ?? null,
    };
  });
  res.json({ wins });
});

router.get('/', requireAuth, async (req, res) => {
  const isAdmin = req.user!.role === 'admin';
  const sql = isAdmin
    ? 'SELECT o.id,o.user_id,o.status,o.total_cents,o.payment_ref,o.win_product_id,o.created_at,o.paid_at,o.payment_method,o.ship_name,o.ship_phone,o.ship_address,u.name AS user_name,u.email AS user_email FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.created_at DESC'
    : 'SELECT id,user_id,status,total_cents,payment_ref,win_product_id,created_at,paid_at,payment_method,ship_name,ship_phone,ship_address FROM orders WHERE user_id=? ORDER BY created_at DESC';
  const [rows] = isAdmin ? await pool.query(sql) : await pool.query(sql, [req.user!.id]);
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
      // Delivery details: use what the checkout form sent, falling back to the
      // saved profile. They must exist so the order can actually be shipped.
      const [uRows] = await conn.query('SELECT name, phone, address FROM users WHERE id=?', [req.user!.id]);
      const u = (uRows as any[])[0] || {};
      const shipName = String(req.body?.ship_name ?? u.name ?? req.user!.name).trim().slice(0, 80);
      const shipPhone = String(req.body?.phone ?? u.phone ?? '').trim();
      const shipAddress = String(req.body?.address ?? u.address ?? '').trim();
      if (shipPhone.length < 7) throw new Error('Add your phone number before placing an order');
      if (shipAddress.length < 5) throw new Error('Add your delivery address before placing an order');
      if (shipPhone !== (u.phone ?? '') || shipAddress !== (u.address ?? '')) {
        await conn.query('UPDATE users SET phone=?, address=? WHERE id=?', [shipPhone, shipAddress, req.user!.id]);
      }
      const [or] = await conn.query(
        'INSERT INTO orders (user_id,status,total_cents,ship_name,ship_phone,ship_address) VALUES (?,?,?,?,?,?)',
        [req.user!.id, 'pending_payment', total, shipName, shipPhone, shipAddress]) as any;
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
  const methodRaw = String(req.body?.payment_method || 'card').toLowerCase();
  const method = ['cash','card','upi'].includes(methodRaw) ? methodRaw : 'card';
  const transactionId = String(req.body?.transaction_id ?? '').trim();
  if (method === 'upi' && (transactionId.length < 4 || transactionId.length > 64)) {
    res.status(400).json({ error: 'Enter a valid UPI transaction ID (4–64 characters)' });
    return;
  }
  try {
    let ref = '';
    const closedProductIds: number[] = [];
    await withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM orders WHERE id=? AND user_id=? FOR UPDATE', [orderId, req.user!.id]);
      const o = (rows as any[])[0];
      if (!o) throw new Error('order not found');
      if (o.status !== 'pending_payment') throw new Error('not payable');
      // decrement stock for order items
      const [items] = await conn.query('SELECT * FROM order_items WHERE order_id=?', [orderId]);
      for (const it of items as any[]) {
        if (it.listing_type === 'auction') {
          const [pRows] = await conn.query('SELECT status, winner_id, listing_type FROM products WHERE id=? FOR UPDATE', [it.product_id]);
          const pp = (pRows as any[])[0];
          if (!pp || pp.listing_type !== 'auction') throw new Error('not an auction');
          if (!['active', 'ended'].includes(pp.status)) throw new Error('auction not available for purchase');
          if (pp.winner_id != null && pp.winner_id !== req.user!.id) throw new Error('auction already won by another buyer');
        }
        const [r] = await conn.query('UPDATE products SET stock = stock - ? WHERE id=? AND stock >= ?', [it.qty, it.product_id, it.qty]) as any;
        if (r.affectedRows === 0) throw new Error('stock changed, cannot fulfill');
        await conn.query("UPDATE products SET status='sold', winner_id=? WHERE id=? AND listing_type='auction' AND status IN ('active','ended') AND (winner_id IS NULL OR winner_id=?)", [req.user!.id, it.product_id, req.user!.id]);
        closedProductIds.push(it.product_id);
        // Buying an auction item (Buy Now / checkout) is a win too — record it permanently,
        // but never overwrite an existing winner's record.
        await conn.query(
          `INSERT INTO auction_wins (product_id, user_id, amount_cents, won_at)
           SELECT ?,?,?,UTC_TIMESTAMP(3) FROM products p
           WHERE p.id=? AND p.listing_type='auction'
             AND NOT EXISTS (SELECT 1 FROM auction_wins w WHERE w.product_id=p.id AND w.user_id <> ?)
           ON DUPLICATE KEY UPDATE amount_cents = VALUES(amount_cents)`,
          [it.product_id, req.user!.id, it.unit_price_cents, it.product_id, req.user!.id]
        );
      }
      // if win_product_id, mark product sold (already)
      ref = method === 'upi' ? transactionId : Math.random().toString(36).slice(2, 10).toUpperCase();
      await conn.query('UPDATE orders SET status=?, payment_ref=?, payment_method=?, paid_at=UTC_TIMESTAMP(3) WHERE id=?', ['paid', ref, method, orderId]);
    });
    // Other viewers of these listings are watching a room that must be told the
    // auction is over, not left showing a live countdown.
    for (const pid of closedProductIds) {
      emitAuctionClosed(pid, { productId: pid, status: 'sold', winner_id: req.user!.id });
    }
    res.json({ ok: true, payment_ref: ref, payment_method: method });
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
      if (!p) throw new Error('not your win');
      if (p.listing_type !== 'auction') throw new Error('not your win');
      if (!['active', 'ended', 'sold'].includes(p.status)) throw new Error('not your win');
      if (p.winner_id == null) {
        // The clock ran out but the admin has not closed this listing yet. The
        // top bidder can claim the win right away; claiming closes the auction.
        const timeUp = p.ends_at != null && new Date(p.ends_at).getTime() <= Date.now();
        const reserveMet = p.reserve_price_cents == null || (p.current_bid_cents ?? 0) >= p.reserve_price_cents;
        const topBidder = p.status === 'active' && p.current_bidder_id === req.user!.id;
        if (!timeUp || !reserveMet || !topBidder) throw new Error('not your win');
        await conn.query("UPDATE products SET winner_id = ?, status = 'ended' WHERE id = ? AND winner_id IS NULL", [req.user!.id, productId]);
        p.winner_id = req.user!.id;
      }
      if (p.winner_id !== req.user!.id) throw new Error('not your win');
      // unique win_product_id guard
      const [existing] = await conn.query('SELECT id FROM orders WHERE win_product_id=?', [productId]);
      if ((existing as any[]).length) throw new Error('already paid');
      const amount = p.current_bid_cents;
      const [uRows] = await conn.query('SELECT name, phone, address FROM users WHERE id=?', [req.user!.id]);
      const u = (uRows as any[])[0] || {};
      const shipPhone = String(req.body?.phone ?? u.phone ?? '').trim();
      const shipAddress = String(req.body?.address ?? u.address ?? '').trim();
      if (shipPhone.length < 7) throw new Error('Add your phone number in My Account before paying');
      if (shipAddress.length < 5) throw new Error('Add your delivery address in My Account before paying');
      if (shipPhone !== (u.phone ?? '') || shipAddress !== (u.address ?? '')) {
        await conn.query('UPDATE users SET phone=?, address=? WHERE id=?', [shipPhone, shipAddress, req.user!.id]);
      }
      const [or] = await conn.query(
        'INSERT INTO orders (user_id,status,total_cents,win_product_id,ship_name,ship_phone,ship_address) VALUES (?,?,?,?,?,?,?)',
        [req.user!.id, 'pending_payment', amount, productId, u.name ?? req.user!.name, shipPhone, shipAddress]) as any;
      const orderId = or.insertId;
      await conn.query(
        'INSERT INTO order_items (order_id,product_id,title_snapshot,unit_price_cents,qty) VALUES (?,?,?,?,?)',
        [orderId, productId, p.title, amount, 1]);
      await conn.query(
        `INSERT INTO auction_wins (product_id, user_id, amount_cents, won_at)
         VALUES (?,?,?,UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE amount_cents = VALUES(amount_cents)`,
        [productId, req.user!.id, amount]);
      return orderId;
    });
    emitAuctionClosed(productId, { productId, status: 'ended', winner_id: req.user!.id });
    res.status(201).json({ orderId });
  } catch (e: any) {
    res.status(400).json({ error: e?.message || 'failed' });
  }
});

export default router;