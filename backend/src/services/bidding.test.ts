import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { pool, withTransaction, closePool } from '../db.js';
import { placeBid, closeExpiredAuctions } from './bidding.js';
import bcrypt from 'bcryptjs';

async function reset() {
  await pool.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of ['bids','products','categories','users']) {
    await pool.query(`DELETE FROM ${t}`);
    await pool.query(`ALTER TABLE ${t} AUTO_INCREMENT = 1`);
  }
  await pool.query('SET FOREIGN_KEY_CHECKS = 1');
}

async function seedAuction(endsInMs = 600_000, startPrice = 100000, inc = 10000, reserve = 150000) {
  const hash = await bcrypt.hash('pw', 10);
  const [u] = await pool.query("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)", ['Admin','admin@test.com',hash,'admin']) as any;
  const adminId = u.insertId;
  const [u2] = await pool.query("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)", ['Buyer1','b1@test.com',hash,'buyer']) as any;
  const b1 = u2.insertId;
  const [u3] = await pool.query("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)", ['Buyer2','b2@test.com',hash,'buyer']) as any;
  const b2 = u3.insertId;
  const [c] = await pool.query("INSERT INTO categories (name,slug) VALUES ('Cat','cat')") as any;
  const catId = c.insertId;
  const now = new Date();
  const starts = new Date(now.getTime() - 3600_000).toISOString().slice(0,23).replace('T',' ');
  const ends = new Date(now.getTime() + endsInMs).toISOString().slice(0,23).replace('T',' ');
  const [p] = await pool.query(
    `INSERT INTO products (seller_id,category_id,title,description,listing_type,starting_price_cents,reserve_price_cents,min_increment_cents,current_bid_cents,bid_count,starts_at,ends_at,original_ends_at,status,stock)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [adminId,catId,'Item','desc','auction',startPrice,reserve,inc,startPrice,0,starts,ends,ends,'active',1]
  ) as any;
  const productId = p.insertId;
  return { adminId, b1, b2, productId, startPrice, inc, reserve };
}

describe('bidding rules', () => {
  beforeEach(async () => { await reset(); });
  afterAll(async () => { await closePool(); });

  it('rejects bid below current + increment', async () => {
    const { b1, productId, startPrice, inc } = await seedAuction();
    const r = await placeBid(productId, b1, startPrice); // equal to current, not +inc
    expect(r.ok).toBe(false);
    const r2 = await placeBid(productId, b1, startPrice + inc - 1);
    expect(r2.ok).toBe(false);
    const r3 = await placeBid(productId, b1, startPrice + inc);
    expect(r3.ok).toBe(true);
  });

  it('rejects bid on closed auction', async () => {
    const { b1, productId } = await seedAuction(-1000); // already ended
    const r = await placeBid(productId, b1, 200000);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/closed|not active|not started/i);
  });

  it('prevents duplicate same amount (concurrent)', async () => {
    const { b1, b2, productId, startPrice, inc } = await seedAuction();
    const amt = startPrice + inc;
    const [r1, r2] = await Promise.all([
      placeBid(productId, b1, amt),
      placeBid(productId, b2, amt),
    ]);
    const oks = [r1, r2].filter((r) => r.ok);
    expect(oks.length).toBe(1);
  });

  it('anti-sniping extends admin-set end time by exactly 2 min when bid in last 2 min', async () => {
    const { b1, productId, startPrice, inc } = await seedAuction(60_000); // ends in 1 min
    const before = (await pool.query('SELECT ends_at FROM products WHERE id=?', [productId])) as any;
    const beforeEnd = new Date(before[0][0].ends_at).getTime();
    const r = await placeBid(productId, b1, startPrice + inc);
    expect(r.ok).toBe(true);
    expect(r.extended).toBe(true);
    expect(r.newEndsAt).toBe(new Date(beforeEnd + 120_000).toISOString());
    const after = (await pool.query('SELECT ends_at, extension_count FROM products WHERE id=?', [productId])) as any;
    const afterEnd = new Date(after[0][0].ends_at).getTime();
    // Exactly 2 minutes added to the admin-set end time.
    expect(afterEnd).toBe(beforeEnd + 120_000);
    expect(after[0][0].extension_count).toBe(1);
  });

  it('closes auction: winner if reserve met else no sale', async () => {
    const { b1, productId, startPrice, inc } = await seedAuction(1000);
    await placeBid(productId, b1, startPrice + inc); // 110000 < reserve 150000
    // force close
    await pool.query("UPDATE products SET ends_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id=?", [productId]);
    await closeExpiredAuctions();
    const [rows] = await pool.query('SELECT status,winner_id FROM products WHERE id=?', [productId]) as any;
    expect(rows[0].status).toBe('ended');
    expect(rows[0].winner_id).toBeNull();
  });
});