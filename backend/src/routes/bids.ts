import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { placeBid, maskName, type PlaceBidResult } from '../services/bidding.js';
import { emitBid } from '../realtime.js';

const router = Router();

// Every rule that decides whether a bid counts lives here and in placeBid():
// auth, product/status, start/end time, reserve of the current price and the
// minimum increment. A bid is stored only after the product row lock is held,
// so two simultaneous requests can never both be accepted.
router.post('/:productId', requireAuth, async (req, res) => {
  const productId = Number(req.params.productId);
  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'invalid product id' });
    return;
  }
  // INT UNSIGNED column: cap the amount so an absurd number is a clean 400
  // instead of a database out-of-range error.
  const schema = z.object({ amount_cents: z.number().int().positive().max(1_000_000_000) });
  const p = schema.safeParse(req.body);
  if (!p.success) {
    res.status(400).json({ error: 'Enter a whole, positive bid amount.' });
    return;
  }

  let result: PlaceBidResult;
  try {
    result = await placeBid(productId, req.user!.id, p.data.amount_cents);
  } catch (e: any) {
    console.error('placeBid failed', e);
    res.status(500).json({ error: 'Could not place your bid. Please try again.' });
    return;
  }
  if (!result.ok) {
    // 409 for "too late" so the client can tell it apart from a bad amount.
    const status = /time is up/.test(result.error ?? '') ? 409 : 400;
    res.status(status).json({ error: result.error });
    return;
  }

  emitBid(productId, {
    productId,
    amount_cents: p.data.amount_cents,
    bidder: maskName(req.user!.name),
    ends_at: result.endsAt ?? null,
    bid_count: result.bidCount ?? null,
    extended: result.extended,
  });
  res.json({
    ok: true,
    bid: result.bid,
    extended: result.extended,
    newEndsAt: result.endsAt,
    bid_count: result.bidCount,
  });
});

// Every live auction the signed-in customer has bid on, with their standing.
router.get('/mine', requireAuth, async (req, res) => {
  const uid = req.user!.id;
  const [rows] = await pool.query(
    `SELECT p.id, p.title, p.image_url, p.status, p.ends_at,
            p.current_bid_cents, p.starting_price_cents, p.min_increment_cents,
            p.bid_count, p.current_bidder_id, p.winner_id,
            (SELECT MAX(b2.amount_cents) FROM bids b2 WHERE b2.product_id=p.id AND b2.user_id=? AND (p.starts_at IS NULL OR b2.created_at >= p.starts_at)) AS my_best_cents,
            (SELECT COUNT(*) FROM bids b3 WHERE b3.product_id=p.id AND b3.user_id=? AND (p.starts_at IS NULL OR b3.created_at >= p.starts_at)) AS my_bid_count
     FROM products p
     WHERE p.listing_type='auction'
       AND p.status='active'
       AND p.ends_at > UTC_TIMESTAMP(3)
       AND EXISTS (SELECT 1 FROM bids b WHERE b.product_id=p.id AND b.user_id=? AND (p.starts_at IS NULL OR b.created_at >= p.starts_at))
     ORDER BY p.ends_at ASC`,
    [uid, uid, uid]
  );
  const bids = (rows as any[]).map((r) => ({
    ...r,
    leading: r.current_bidder_id === uid,
    bidding_open: new Date(r.ends_at).getTime() > Date.now(),
    next_bid_cents: (r.current_bid_cents ?? r.starting_price_cents ?? 0) + (r.min_increment_cents ?? 0),
  }));
  res.json({ bids });
});

router.get('/:productId', async (req, res) => {
  const productId = Number(req.params.productId);
  const [rows] = await pool.query(
    `SELECT b.id,b.amount_cents,b.created_at,u.name AS bidder_name FROM bids b JOIN users u ON u.id=b.user_id
     WHERE b.product_id=? ORDER BY b.created_at DESC LIMIT 100`, [productId]);
  res.json({ bids: (rows as any[]).map((b) => ({
    id: b.id, amount_cents: b.amount_cents, created_at: b.created_at,
    bidder: maskName(b.bidder_name),
  })) });
});

export default router;
