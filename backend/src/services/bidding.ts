import { withTransaction } from '../db.js';
import { config } from '../config.js';
import { pool } from '../db.js';

export interface PlaceBidResult {
  ok: boolean;
  error?: string;
  bid?: { id: number; amount_cents: number; created_at: string };
  extended?: boolean;
  newEndsAt?: string;
}

export async function placeBid(productId: number, userId: number, amountCents: number): Promise<PlaceBidResult> {
  return withTransaction(async (conn) => {
    // Lock the product row.
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [productId]);
    const p = (rows as any[])[0];
    if (!p) return { ok: false, error: 'product not found' };
    if (p.listing_type !== 'auction') return { ok: false, error: 'not an auction' };
    if (p.status !== 'active') return { ok: false, error: 'auction not active' };

    const now = new Date();
    const starts = new Date(p.starts_at);
    const ends = new Date(p.ends_at);
    if (now < starts) return { ok: false, error: 'auction not started' };
    if (now >= ends) {
      // close it
      await closeAuctionInTx(conn, p);
      return { ok: false, error: 'auction closed' };
    }

    const current = p.current_bid_cents ?? p.starting_price_cents;
    const minInc = p.min_increment_cents;
    if (amountCents < current + minInc) {
      return { ok: false, error: `bid must be at least ₹${((current + minInc) / 100).toLocaleString()} (current ₹${(current / 100).toLocaleString()} + increment ₹${(minInc / 100).toLocaleString()})` };
    }

    // Reserve check not needed at bid time.

    // Insert bid (unique product+amount guards duplicates).
    try {
      const [r] = await conn.query(
        'INSERT INTO bids (product_id, user_id, amount_cents) VALUES (?,?,?)',
        [productId, userId, amountCents]
      ) as any;
      const bidId = r.insertId;

      // Anti-sniping
      let newEnds = ends;
      let extended = false;
      const remaining = ends.getTime() - now.getTime();
      if (remaining <= config.antiSniping.windowMs) {
        newEnds = new Date(ends.getTime() + config.antiSniping.extensionMs);
        extended = true;
      }

      await conn.query(
        `UPDATE products SET current_bid_cents = ?, current_bidder_id = ?, bid_count = bid_count + 1,
         ends_at = ?, extension_count = extension_count + ? WHERE id = ?`,
        [amountCents, userId, newEnds, extended ? 1 : 0, productId]
      );

      // fetch created_at
      const [br] = await conn.query('SELECT created_at FROM bids WHERE id = ?', [bidId]);
      const createdAt = (br as any[])[0].created_at;
      return {
        ok: true,
        bid: { id: bidId, amount_cents: amountCents, created_at: createdAt },
        extended,
        newEndsAt: extended ? newEnds.toISOString() : undefined,
      };
    } catch (e: any) {
      if (e?.code === 'ER_DUP_ENTRY') {
        return { ok: false, error: 'duplicate bid amount' };
      }
      throw e;
    }
  });
}

export async function closeAuctionInTx(conn: any, p: any): Promise<void> {
  // Determine winner
  const [bids] = await conn.query(
    'SELECT user_id, amount_cents FROM bids WHERE product_id = ? ORDER BY amount_cents DESC, created_at ASC LIMIT 1',
    [p.id]
  );
  const top = (bids as any[])[0];
  let winnerId: number | null = null;
  let status = 'ended';
  if (top) {
    const reserve = p.reserve_price_cents;
    if (reserve == null || top.amount_cents >= reserve) {
      winnerId = top.user_id;
      status = 'ended'; // winner set; status ended but winner_id present -> sold? use 'sold' for won
      status = 'sold';
    }
  }
  await conn.query(
    'UPDATE products SET status = ?, winner_id = ?, ends_at = LEAST(ends_at, UTC_TIMESTAMP(3)) WHERE id = ?',
    [status, winnerId, p.id]
  );
}

export async function closeExpiredAuctions(): Promise<number> {
  // Find active auctions past end time
  const [rows] = await pool.query(
    "SELECT * FROM products WHERE listing_type='auction' AND status='active' AND ends_at <= UTC_TIMESTAMP(3)"
  );
  let n = 0;
  for (const p of rows as any[]) {
    try {
      await withTransaction(async (conn) => {
        const [r] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [p.id]);
        const pp = (r as any[])[0];
        if (!pp || pp.status !== 'active') return;
        const ends = new Date(pp.ends_at);
        if (ends > new Date()) return;
        await closeAuctionInTx(conn, pp);
      });
      n++;
    } catch (e) {
      console.error('close error', e);
    }
  }
  return n;
}

export function maskName(name: string): string {
  if (!name || name.length <= 2) return name;
  return name[0] + '***' + name[name.length - 1];
}