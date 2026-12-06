import { pool } from '../db.js';
import { safeChat, safeEmbed } from './aiProvider.js';
import { z } from 'zod';

export function cosine(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { const ai = a[i]!; const bi = b[i]!; dot += ai*bi; na += ai*ai; nb += bi*bi; }
  const d = Math.sqrt(na)*Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}

export function productText(p: any): string {
  const tags = Array.isArray(p.tags) ? p.tags : (typeof p.tags === 'string' ? JSON.parse(p.tags || '[]') : []);
  const specs = p.specs ? (typeof p.specs === 'string' ? p.specs : JSON.stringify(p.specs)) : '';
  return [p.title, p.description, (tags as string[]).join(' '), specs, p.category_name || ''].join(' ');
}

export async function ensureEmbedding(productId: number, text: string): Promise<number[]> {
  // check cache
  const [rows] = await pool.query('SELECT vector FROM product_embeddings WHERE product_id=? AND model=?', [productId, 'default']);
  const r = (rows as any[])[0];
  if (r) {
    try { return JSON.parse(r.vector); } catch {}
  }
  const vec = await safeEmbed(text);
  await pool.query(
    `INSERT INTO product_embeddings (product_id, model, dim, vector) VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE vector=VALUES(vector), dim=VALUES(dim), updated_at=CURRENT_TIMESTAMP(3)`,
    [productId, 'default', vec.length, JSON.stringify(vec)]
  );
  return vec;
}

export async function buildCatalogEmbeddings(products: any[]): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  for (const p of products) {
    const vec = await ensureEmbedding(p.id, productText(p));
    map.set(p.id, vec);
  }
  return map;
}

// NL search: parse price bounds + category hints, then semantic rank
export interface NLFilter {
  q: string;
  minPrice?: number;
  maxPrice?: number;
  category?: string;
  keywords: string[];
}

export function parseNLQuery(query: string): NLFilter {
  const q = query.trim();
  const lower = q.toLowerCase();
  const filter: NLFilter = { q, keywords: [] };
  // price: under 50k, below 50000, > 1000, between x and y
  const under = lower.match(/under\s+(\d+(?:\.\d+)?)\s*k?/);
  if (under) {
    let val = parseFloat(under[1]!);
    if (lower.includes(under[0]!) && under[0]!.includes('k')) val *= 1000;
    // handle "50k"
    if (/k\b/.test(under[0])) val *= 1000;
    filter.maxPrice = Math.round(val);
  }
  const above = lower.match(/(?:over|above|more than)\s+(\d+(?:\.\d+)?)\s*k?/);
  if (above) {
    let val = parseFloat(above[1]!);
    if (/k\b/.test(above[0])) val *= 1000;
    filter.minPrice = Math.round(val);
  }
  const between = lower.match(/between\s+(\d+(?:\.\d+)?)\s*k?\s+and\s+(\d+(?:\.\d+)?)\s*k?/);
  if (between) {
    let a = parseFloat(between[1]!), b = parseFloat(between[2]!);
    if (/k/.test(between[0]!)) { /* heuristic: if numbers small treat k */ }
    if (a < 1000 && /k/i.test(q)) { a *= 1000; b *= 1000; }
    filter.minPrice = Math.round(Math.min(a, b));
    filter.maxPrice = Math.round(Math.max(a, b));
  }
  // category hints
  const catHints: Record<string, string> = {
    sofa: 'furniture', chair: 'furniture', table: 'furniture', bed: 'furniture',
    phone: 'electronics', laptop: 'electronics', monitor: 'electronics', headphones: 'electronics', watch: 'electronics',
    shoe: 'fashion', jacket: 'fashion', saree: 'fashion', handbag: 'fashion',
    kitchen: 'home-kitchen', coffee: 'home-kitchen', fryer: 'home-kitchen', blender: 'home-kitchen', vacuum: 'home-kitchen',
    cricket: 'sports', yoga: 'sports', dumbbell: 'sports', treadmill: 'sports', bicycle: 'sports',
  };
  for (const [k, v] of Object.entries(catHints)) {
    if (lower.includes(k)) { filter.category = v; break; }
  }
  // keywords: strip price phrases
  const cleaned = lower.replace(/under\s+\d+(?:\.\d+)?\s*k?/g, '')
    .replace(/(?:over|above|more than)\s+\d+(?:\.\d+)?\s*k?/g, '')
    .replace(/between\s+\d+(?:\.\d+)?\s*k?\s+and\s+\d+(?:\.\d+)?\s*k?/g, '')
    .trim();
  filter.keywords = cleaned.split(/\s+/).filter(Boolean);
  return filter;
}

// Try AI to structure; fall back to heuristic parse
export async function structureNLQuery(query: string): Promise<NLFilter> {
  const base = parseNLQuery(query);
  const raw = await safeChat([
    { role: 'system', content: 'Extract filters from a shopping query. Return JSON: {"keywords":[],"minPrice":number|null,"maxPrice":number|null,"category":string|null}. Categories: furniture,electronics,fashion,home-kitchen,sports. Prices in INR (rupees).' },
    { role: 'user', content: query },
  ], { json: true });
  if (raw) {
    try {
      const j = JSON.parse(raw);
      const schema = z.object({
        keywords: z.array(z.string()).optional(),
        minPrice: z.number().nullable().optional(),
        maxPrice: z.number().nullable().optional(),
        category: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(j);
      if (parsed.success) {
        const d = parsed.data;
        if (Array.isArray(d.keywords)) base.keywords = d.keywords;
        if (typeof d.minPrice === 'number') base.minPrice = d.minPrice;
        if (typeof d.maxPrice === 'number') base.maxPrice = d.maxPrice;
        if (typeof d.category === 'string') base.category = d.category;
      }
    } catch {}
  }
  return base;
}

export async function priceGuidance(product: any, similar: any[]): Promise<{ verdict: string; reasoning: string }> {
  const prices = similar.map((s) => (s.current_bid_cents ?? s.price_cents ?? s.starting_price_cents ?? 0)).filter((n) => n > 0);
  const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;
  const cur = product.current_bid_cents ?? product.price_cents ?? product.starting_price_cents ?? 0;
  let verdict = 'fair';
  if (avg > 0) {
    if (cur < avg * 0.8) verdict = 'low';
    else if (cur > avg * 1.2) verdict = 'high';
  }
  const reasoning = `Compared to ${similar.length} similar items (avg ${Math.round(avg)}). Current ${Math.round(cur)}. ${verdict === 'low' ? 'Looks underpriced vs peers.' : verdict === 'high' ? 'Above peer average.' : 'In line with peers.'}`;
  // optionally enhance with AI
  const ai = await safeChat([
    { role: 'system', content: 'Given a product and similar items, say if current bid/price is low, fair or high. Return JSON: {"verdict":"low|fair|high","reasoning":"..."}' },
    { role: 'user', content: JSON.stringify({ product: { title: product.title, price: cur }, similar: similar.map((s) => ({ title: s.title, price: s.current_bid_cents ?? s.price_cents })) }) },
  ], { json: true });
  if (ai) {
    try {
      const j = JSON.parse(ai);
      const schema = z.object({
        verdict: z.enum(['low', 'fair', 'high']).optional(),
        reasoning: z.string().optional(),
      });
      const parsed = schema.safeParse(j);
      if (parsed.success) {
        const d = parsed.data;
        if (d.verdict) verdict = d.verdict;
        if (d.reasoning) return { verdict, reasoning: d.reasoning };
      }
    } catch {}
  }
  return { verdict, reasoning };
}