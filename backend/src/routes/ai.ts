import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  structureNLQuery, cosine, productText, ensureEmbedding, buildCatalogEmbeddings, priceGuidance,
} from '../services/ai.js';
import { safeChat, safeEmbed } from '../services/aiProvider.js';

const router = Router();

async function fetchProducts(where = 'status="active"'): Promise<any[]> {
  const [rows] = await pool.query(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id=p.category_id WHERE ${where}`);
  return rows as any[];
}

router.post('/nl-search', async (req, res) => {
  const p = z.object({ query: z.string().min(1) }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const filter = await structureNLQuery(p.data.query);
  // fetch all active products
  let products = await fetchProducts();
  // filter price
  if (filter.minPrice != null) products = products.filter((x) => (x.current_bid_cents ?? x.price_cents ?? x.starting_price_cents ?? 0) >= filter.minPrice! * 100);
  if (filter.maxPrice != null) products = products.filter((x) => (x.current_bid_cents ?? x.price_cents ?? x.starting_price_cents ?? 0) <= filter.maxPrice! * 100);
  if (filter.category) products = products.filter((x) => x.category_slug === filter.category || x.category_name.toLowerCase().includes(filter.category!));
  // semantic rank
  const qVec = await safeEmbed([filter.keywords.join(' '), p.data.query].join(' '));
  const pVecs = await buildCatalogEmbeddings(products);
  const scored = products.map((prod) => ({
    ...prod,
    _score: cosine(qVec, pVecs.get(prod.id) || []),
  }));
  // keyword boost
  for (const s of scored) {
    const hay = productText(s).toLowerCase();
    for (const kw of filter.keywords) if (hay.includes(kw)) s._score += 0.1;
  }
  scored.sort((a, b) => b._score - a._score);
  // fallback: if no results, keyword search
  if (scored.length === 0) {
    const all = await fetchProducts();
    const kw = filter.keywords.join(' ');
    const fb = all.filter((x) => productText(x).toLowerCase().includes(kw.split(' ')[0] || ''));
    return res.json({ filter, products: fb, fallback: true });
  }
  res.json({ filter, products: scored });
});

router.get('/similar/:productId', async (req, res) => {
  const id = Number(req.params.productId);
  const [rows] = await pool.query('SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=?', [id]);
  const target = (rows as any[])[0];
  if (!target) { res.status(404).json({ error: 'not found' }); return; }
  const all = await fetchProducts('status="active" AND p.id <> ' + id);
  const targetVec = await ensureEmbedding(target.id, productText(target));
  const vecs = await buildCatalogEmbeddings(all);
  const scored = all.map((p) => ({ ...p, _score: cosine(targetVec, vecs.get(p.id) || []) }));
  scored.sort((a, b) => b._score - a._score);
  res.json({ products: scored.slice(0, 6) });
});

router.post('/price-guidance', async (req, res) => {
  const p = z.object({ productId: z.number().int() }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const [rows] = await pool.query('SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=?', [p.data.productId]);
  const product = (rows as any[])[0];
  if (!product) { res.status(404).json({ error: 'not found' }); return; }
  const all = await fetchProducts('status="active" AND p.id <> ' + product.id);
  const vecs = await buildCatalogEmbeddings(all);
  const tVec = await ensureEmbedding(product.id, productText(product));
  const similar = all.map((x) => ({ ...x, _score: cosine(tVec, vecs.get(x.id) || []) }))
    .sort((a, b) => b._score - a._score).slice(0, 5);
  const g = await priceGuidance(product, similar);
  res.json({ ...g, similar });
});

router.post('/listing-assistant', requireAuth, requireRole('admin'), async (req, res) => {
  const p = z.object({ bullets: z.string().min(1), imageUrl: z.string().optional() }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const [cats] = await pool.query('SELECT id,name,slug FROM categories');
  const categories = cats as any[];
  const raw = await safeChat([
    { role: 'system', content: `You are a product listing assistant. Given bullet points, produce a JSON object with keys: title, description, category (one of: ${categories.map((c) => c.slug).join(', ')}), tags (array of strings). Return only JSON.` },
    { role: 'user', content: p.data.bullets },
  ], { json: true });
  let result: any = null;
  if (raw) {
    try {
      const j = JSON.parse(raw);
      if (j && (j.title || j.description)) result = j;
    } catch {}
  }
  if (!result) {
    // heuristic fallback
    const title = (p.data.bullets.split('\n')[0] ?? '').slice(0, 80) || 'New Product';
    result = { title, description: p.data.bullets, category: categories[0]?.slug, tags: p.data.bullets.toLowerCase().split(/\W+/).filter((w) => w.length > 3).slice(0, 6) };
  }
  // map category slug -> id
  const cat = categories.find((c) => c.slug === result.category) || categories[0]!;
  result.category_id = cat?.id;
  result.category_name = cat?.name;
  res.json(result);
});

router.post('/chat', async (req, res) => {
  const p = z.object({ message: z.string().min(1), history: z.array(z.any()).optional() }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const products = await fetchProducts();
  const catalog = products.map((x) => ({ id: x.id, title: x.title, price: x.price_cents ?? x.starting_price_cents, type: x.listing_type, category: x.category_name }));
  const raw = await safeChat([
    { role: 'system', content: `You are a shopping assistant. You may only reference products from this catalogue (JSON below). Never invent items. Return JSON: {"answer":"...","productIds":[ids]}. Catalogue: ${JSON.stringify(catalog).slice(0, 6000)}` },
    ...(p.data.history || []).slice(-6).map((h: any) => ({ role: h.role, content: h.content })),
    { role: 'user', content: p.data.message },
  ], { json: true });
  let result: any = { answer: 'Sorry, I could not process that.', productIds: [] };
  if (raw) {
    try { result = JSON.parse(raw); } catch { result = { answer: raw, productIds: [] }; }
  }
  if (!result.productIds) result.productIds = [];
  // validate ids exist
  const validIds = new Set(products.map((x) => x.id));
  result.productIds = result.productIds.filter((id: number) => validIds.has(id));
  res.json(result);
});

router.post('/qa', async (req, res) => {
  const p = z.object({ productId: z.number().int(), question: z.string().min(1) }).safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.flatten() }); return; }
  const [rows] = await pool.query('SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=?', [p.data.productId]);
  const product = (rows as any[])[0];
  if (!product) { res.status(404).json({ error: 'not found' }); return; }
  const raw = await safeChat([
    { role: 'system', content: 'Answer the buyer question using only the product description and specs. If unknown, say so. Return JSON: {"answer":"..."}. ' },
    { role: 'user', content: `Product: ${JSON.stringify({ title: product.title, description: product.description, specs: product.specs, category: product.category_name })}\nQuestion: ${p.data.question}` },
  ], { json: true });
  let answer = 'I could not answer that.';
  if (raw) { try { answer = JSON.parse(raw).answer ?? raw; } catch { answer = raw; } }
  res.json({ answer });
});

export default router;