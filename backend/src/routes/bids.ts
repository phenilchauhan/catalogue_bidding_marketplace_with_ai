import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { placeBid } from '../services/bidding.js';
import { emitBid, emitAuctionClosed } from '../realtime.js';
import { closeExpiredAuctions } from '../services/bidding.js';

const router = Router();

router.post('/:productId', requireAuth, async (req, res) => {
  await closeExpiredAuctions();
  const productId = Number(req.params.productId);
  const schema = z.object({ amount_cents: z.number().int().positive() });
  const p = schema.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const result = await placeBid(productId, req.user!.id, p.data.amount_cents);
  if (!result.ok) { res.status(400).json({ error: result.error }); return; }
  // fetch product for ends_at
  const [rows] = await pool.query('SELECT current_bid_cents, ends_at, bid_count, status, winner_id FROM products WHERE id = ?', [productId]);
  const prod = (rows as any[])[0];
  emitBid(productId, {
    productId, amount_cents: p.data.amount_cents, bidder: req.user!.name[0] + '***' + req.user!.name[req.user!.name.length-1],
    ends_at: prod.ends_at, bid_count: prod.bid_count, extended: result.extended,
  });
  if (prod.status !== 'active') {
    emitAuctionClosed(productId, { productId, status: prod.status, winner_id: prod.winner_id });
  }
  res.json({ ok: true, bid: result.bid, extended: result.extended, newEndsAt: result.newEndsAt });
});

router.get('/:productId', async (req, res) => {
  const productId = Number(req.params.productId);
  const [rows] = await pool.query(
    `SELECT b.id,b.amount_cents,b.created_at,u.name AS bidder_name FROM bids b JOIN users u ON u.id=b.user_id
     WHERE b.product_id=? ORDER BY b.created_at DESC LIMIT 100`, [productId]);
  res.json({ bids: (rows as any[]).map((b) => ({
    id: b.id, amount_cents: b.amount_cents, created_at: b.created_at,
    bidder: b.bidder_name[0] + '***' + b.bidder_name[b.bidder_name.length - 1],
  })) });
});

export default router;