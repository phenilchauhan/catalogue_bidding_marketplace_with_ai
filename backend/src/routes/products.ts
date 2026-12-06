import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { finalizeAuction } from '../services/bidding.js';

const router = Router();

router.get('/categories', async (_req, res) => {
  const [rows] = await pool.query('SELECT id,name,slug FROM categories ORDER BY name');
  res.json({ categories: rows });
});

const listSchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  type: z.enum(['fixed', 'auction']).optional(),
  sort: z.enum(['price_asc', 'price_desc', 'newest', 'ending_soon']).optional(),
  status: z.string().optional(),
  all: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

router.get('/', async (req, res) => {
  const p = listSchema.safeParse(req.query);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const { q, category, type, sort, page, limit, status, all } = p.data;
  const where: string[] = [];
  const params: any[] = [];
  if (!all && !status) where.push("status = 'active'");
  else if (status) { where.push('status = ?'); params.push(status); }
  if (q) { where.push('(title LIKE ? OR description LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (category) { where.push('c.slug = ?'); params.push(category); }
  if (type) { where.push('listing_type = ?'); params.push(type); }
  let orderBy = 'p.created_at DESC';
  if (sort === 'price_asc') orderBy = 'COALESCE(price_cents, starting_price_cents, current_bid_cents) ASC';
  if (sort === 'price_desc') orderBy = 'COALESCE(price_cents, starting_price_cents, current_bid_cents) DESC';
  if (sort === 'newest') orderBy = 'p.created_at DESC';
  if (sort === 'ending_soon') orderBy = 'p.ends_at ASC';

  const join = 'JOIN categories c ON c.id = p.category_id';
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p ${join} ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
  params.push(limit, (page - 1) * limit);
  const [rows] = await pool.query(sql, params);
  // count
  const countSql = where.length
    ? `SELECT COUNT(*) AS n FROM products p ${join} WHERE ${where.join(' AND ')}`
    : `SELECT COUNT(*) AS n FROM products p ${join}`;
  const [cr] = await pool.query(countSql, params.slice(0, params.length - 2));
  res.json({ products: rows, total: (cr as any[])[0].n, page, limit });
});

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) { res.status(400).json({ error: 'bad id' }); return; }
  const [rows] = await pool.query(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug, u.name AS seller_name
     FROM products p JOIN categories c ON c.id=p.category_id JOIN users u ON u.id=p.seller_id
     WHERE p.id = ?`, [id]);
  const product = (rows as any[])[0];
  if (!product) { res.status(404).json({ error: 'not found' }); return; }
  // bids
  const [bids] = await pool.query(
    `SELECT b.id,b.amount_cents,b.created_at, u.name AS bidder_name FROM bids b JOIN users u ON u.id=b.user_id
     WHERE b.product_id = ? ORDER BY b.created_at DESC LIMIT 50`, [id]);
  const masked = (bids as any[]).map((b) => ({
    id: b.id, amount_cents: b.amount_cents, created_at: b.created_at,
    bidder: maskName(b.bidder_name),
  }));
  res.json({ product, bids: masked });
});

function maskName(name: string): string {
  if (!name || name.length <= 2) return name;
  return name[0] + '***' + name[name.length - 1];
}

// Admin CRUD
const productSchema = z.object({
  title: z.string().min(1).max(160),
  description: z.string().min(1),
  specs: z.record(z.any()).optional().nullable(),
  tags: z.array(z.string()).optional().nullable(),
  image_url: z.string().url().optional().nullable().or(z.literal('')),
  category_id: z.number().int(),
  listing_type: z.enum(['fixed', 'auction']),
  price_cents: z.number().int().min(0).optional().nullable(),
  starting_price_cents: z.number().int().min(0).optional().nullable(),
  reserve_price_cents: z.number().int().min(0).optional().nullable(),
  min_increment_cents: z.number().int().min(0).optional().nullable(),
  starts_at: z.string().optional().nullable(),
  ends_at: z.string().optional().nullable(),
  original_ends_at: z.string().optional().nullable(),
  stock: z.number().int().min(0).default(1),
  status: z.enum(['active','sold','ended','cancelled']).optional(),
});

router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
  const p = productSchema.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const d = p.data;
  try {
    const [r] = await pool.query(
      `INSERT INTO products (seller_id,category_id,title,description,specs,tags,image_url,listing_type,price_cents,starting_price_cents,reserve_price_cents,min_increment_cents,starts_at,ends_at,original_ends_at,status,stock,current_bid_cents,bid_count)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [req.user!.id, d.category_id, d.title, d.description,
        d.specs ? JSON.stringify(d.specs) : null, d.tags ? JSON.stringify(d.tags) : null,
        d.image_url || null, d.listing_type, d.price_cents ?? null, d.starting_price_cents ?? null,
        d.reserve_price_cents ?? null, d.min_increment_cents ?? null,
        d.starts_at ?? null, d.ends_at ?? null, d.ends_at ?? null, 'active', d.stock,
        d.listing_type === 'auction' ? d.starting_price_cents : null, 0]
    ) as any;
    res.status(201).json({ id: r.insertId });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || 'create failed' });
  }
});

router.put('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const p = productSchema.partial().safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const d = p.data;
  const fields: string[] = [];
  const vals: any[] = [];
  const map: Record<string, any> = {
    title: d.title, description: d.description, category_id: d.category_id,
    listing_type: d.listing_type, price_cents: d.price_cents, starting_price_cents: d.starting_price_cents,
    reserve_price_cents: d.reserve_price_cents, min_increment_cents: d.min_increment_cents,
    starts_at: d.starts_at, ends_at: d.ends_at, original_ends_at: d.original_ends_at, stock: d.stock,
    status: d.status,
  };
  for (const [k, v] of Object.entries(map)) {
    if (v !== undefined) { fields.push(`${k} = ?`); vals.push(v); }
  }
  if (d.specs !== undefined) { fields.push('specs = ?'); vals.push(d.specs ? JSON.stringify(d.specs) : null); }
  if (d.tags !== undefined) { fields.push('tags = ?'); vals.push(d.tags ? JSON.stringify(d.tags) : null); }
  if (d.image_url !== undefined) { fields.push('image_url = ?'); vals.push(d.image_url || null); }
  // Reactivating a product must actually stick. An auction whose end time has
  // already passed would be closed again by the 5s auction closer, so give it a
  // fresh 10-minute window and clear any previous winner. Only do this when the
  // admin did not explicitly supply new start/end times.
  if (d.status === 'active') {
    fields.push('winner_id = NULL');
    // Re-listing restarts the live auction: old bids no longer count as the
    // current price/leader, so a re-activated item is not "won" by a stale bid.
    // The bid history rows are kept (permanent record), but the live state resets.
    const anyD = d as any;
    if (anyD.current_bid_cents === undefined) fields.push('current_bid_cents = starting_price_cents');
    if (anyD.current_bidder_id === undefined) fields.push('current_bidder_id = NULL');
    if (anyD.bid_count === undefined) fields.push('bid_count = 0');
    if (d.ends_at === undefined) {
      fields.push("ends_at = CASE WHEN listing_type = 'auction' AND (ends_at IS NULL OR ends_at <= UTC_TIMESTAMP(3)) THEN DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 10 MINUTE) ELSE ends_at END");
    }
    if (d.starts_at === undefined) {
      fields.push("starts_at = CASE WHEN listing_type = 'auction' AND (starts_at IS NULL OR starts_at > UTC_TIMESTAMP(3)) THEN UTC_TIMESTAMP(3) ELSE starts_at END");
    }
  }
  if (fields.length === 0) { res.json({ ok: true }); return; }
  vals.push(id);
  try {
    await pool.query(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`, vals);
    // Only an explicit admin close ends an auction; record its winner then.
    if (d.status === 'ended' || d.status === 'sold') {
      await finalizeAuction(id, d.status);
    }
    res.json({ ok: true });
  } catch (e: any) {
    res.status(400).json({ error: e?.sqlMessage || e?.message || 'update failed' });
  }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  await pool.query("UPDATE products SET status='cancelled' WHERE id = ?", [id]);
  res.json({ ok: true });
});

export default router;