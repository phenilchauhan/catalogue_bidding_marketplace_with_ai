import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  structureNLQuery, cosine, productText, ensureEmbedding, buildCatalogEmbeddings, priceGuidance,
} from '../services/ai.js';
import { safeChat, safeEmbed, isBidAdviceQuestion } from '../services/aiProvider.js';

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
  if (filter.minPrice != null) products = products.filter((x) => (x.current_bid_cents ?? x.price_cents ?? x.starting_price_cents ?? 0) >= filter.minPrice!);
  if (filter.maxPrice != null) products = products.filter((x) => (x.current_bid_cents ?? x.price_cents ?? x.starting_price_cents ?? 0) <= filter.maxPrice!);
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
      const schema = z.object({
        title: z.string().optional(),
        description: z.string().optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
      });
      const parsed = schema.safeParse(j);
      if (parsed.success && (parsed.data.title || parsed.data.description)) result = parsed.data;
    } catch {}
  }
  if (!result) {
    // heuristic fallback (offline)
    const lines = p.data.bullets.split('\n').map((l) => l.trim()).filter(Boolean);
    const title = (lines[0] ?? '').slice(0, 80) || 'New Product';
    const lower = p.data.bullets.toLowerCase();
    const catHints: Record<string, string> = {
      sofa: 'furniture', chair: 'furniture', table: 'furniture', bed: 'furniture',
      phone: 'electronics', laptop: 'electronics', monitor: 'electronics', headphones: 'electronics', watch: 'electronics',
      shoe: 'fashion', jacket: 'fashion', saree: 'fashion', handbag: 'fashion',
      kitchen: 'home-kitchen', coffee: 'home-kitchen', fryer: 'home-kitchen', blender: 'home-kitchen', vacuum: 'home-kitchen',
      cricket: 'sports', yoga: 'sports', dumbbell: 'sports', treadmill: 'sports', bicycle: 'sports',
    };
    let catSlug = categories[0]?.slug;
    for (const [k, v] of Object.entries(catHints)) {
      if (lower.includes(k)) { catSlug = v; break; }
    }
    const tagSet = new Set(p.data.bullets.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
    const tags = Array.from(tagSet).slice(0, 6);
    result = { title, description: p.data.bullets, category: catSlug, tags };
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
    try {
      const j = JSON.parse(raw);
      const schema = z.object({ answer: z.string().optional(), productIds: z.array(z.number()).optional() });
      const parsed = schema.safeParse(j);
      if (parsed.success) result = { answer: parsed.data.answer ?? result.answer, productIds: parsed.data.productIds ?? [] };
      else result = { answer: raw, productIds: [] };
    } catch { result = { answer: raw, productIds: [] }; }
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

  // Live auction state so answers (especially bid advice) reflect the latest bids.
  const [bidRows] = await pool.query('SELECT amount_cents, user_id FROM bids WHERE product_id=?', [p.data.productId]);
  const bids = bidRows as any[];
  const currentBid = product.listing_type === 'auction'
    ? (product.current_bid_cents ?? product.starting_price_cents ?? 0)
    : (product.price_cents ?? 0);
  const minIncrement = product.min_increment_cents || 0;
  const endsAtMs = product.ends_at ? new Date(product.ends_at).getTime() : null;
  const auction = {
    currentBid,
    minIncrement,
    minNextBid: currentBid + minIncrement,
    buyNow: product.price_cents ?? null,
    bidCount: bids.length,
    bidderCount: new Set(bids.map((b) => b.user_id)).size,
    endsAt: product.ends_at ?? null,
    timeLeftMs: endsAtMs !== null ? Math.max(0, endsAtMs - Date.now()) : null,
    status: product.status,
  };
  const wantsBidAdvice = isBidAdviceQuestion(p.data.question);
  const raw = await safeChat([
    { role: 'system', content: 'You are a marketplace assistant for a live auction. Answer only from the product and live-auction data provided. If the buyer asks what to bid, recommend a specific amount: the minimum valid next bid plus a small safe range, and mention the current bid, minimum increment, time left, competition and Buy Now when available. If a detail is missing, say so. Reply in 2-4 short lines. Return JSON: {"answer":"..."}.' },
    { role: 'user', content: `Product: ${JSON.stringify({ title: product.title, description: product.description, specs: product.specs, category: product.category_name })}\nLive auction: ${JSON.stringify(auction)}\nQuestion: ${p.data.question}` },
  ], { json: true });
  let answer = wantsBidAdvice
    ? [
        `Recommended bid: ₹${auction.minNextBid.toLocaleString('en-IN')} — the current bid is ₹${currentBid.toLocaleString('en-IN')}${minIncrement ? ` plus the ₹${minIncrement.toLocaleString('en-IN')} minimum increment` : ''}.`,
        Number(auction.buyNow) > 0 ? `Buy Now is ₹${Number(auction.buyNow).toLocaleString('en-IN')} if you want it guaranteed.` : '',
      ].filter(Boolean).join('\n')
    : 'I could not answer that.';
  if (raw) { try { const j = JSON.parse(raw); const parsed = z.object({ answer: z.string().optional() }).safeParse(j); if (parsed.success && parsed.data.answer) answer = parsed.data.answer; else answer = raw; } catch { answer = raw; } }
  const canBid = product.listing_type === 'auction' && product.status === 'active' && (endsAtMs === null || endsAtMs > Date.now());
  res.json({ answer, suggestedBid: wantsBidAdvice && canBid ? auction.minNextBid : null });
});

export default router;