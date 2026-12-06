import { config } from '../config.js';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }

export interface AIProvider {
  name: string;
  chat(messages: ChatMessage[], opts?: { json?: boolean; timeoutMs?: number }): Promise<string>;
  embed(text: string): Promise<number[]>;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }).catch((e) => { clearTimeout(t); reject(e); });
  });
}

// ---- Heuristic provider (offline, deterministic) ----
function hashEmbed(text: string, dim = 64): number[] {
  const v = new Array(dim).fill(0);
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const tok of tokens) {
    let h = 0;
    for (let i = 0; i < tok.length; i++) h = (h * 31 + tok.charCodeAt(i)) >>> 0;
    v[h % dim] += 1;
    // bigram
    for (let i = 0; i + 1 < tok.length; i++) {
      let h2 = 0;
      const bg = tok.slice(i, i + 2);
      for (let j = 0; j < bg.length; j++) h2 = (h2 * 31 + bg.charCodeAt(j)) >>> 0;
      v[(h2 + 7) % dim] += 0.5;
    }
  }
  // normalize
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

function formatTimeLeft(ms: number): string {
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'less than a minute';
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function isBidAdviceQuestion(question: string): boolean {
  const q = question.toLowerCase();
  if (/how many bids/.test(q)) return false;
  return /\b(bid|bids|bidding)\b/.test(q)
    || /\bhow much (should|can|do|to|would|is)\b/.test(q)
    || /\b(what|which) (price|amount|bid)\b/.test(q)
    || /\brecommend(ed|ation)? (price|bid|amount)\b/.test(q);
}

const heuristic: AIProvider = {
  name: 'heuristic',
  async chat(messages) {
    const last = messages[messages.length - 1]?.content ?? '';
    const system = messages[0]?.content ?? '';
    // Q&A over a product (includes live auction state for bid advice)
    if (/Product:\s*\{/.test(last) && /Question:/i.test(last)) {
      const qm = last.match(/Question:\s*(.*)$/is);
      const question = (qm && qm[1] ? qm[1] : last).trim();
      const pm = last.match(/Product:\s*(\{[^\n]*\})/i);
      let product: any = null;
      if (pm) { try { product = JSON.parse(pm[1]!); } catch {} }
      const am = last.match(/Live auction:\s*(\{[^\n]*\})/i);
      let auction: any = null;
      if (am) { try { auction = JSON.parse(am[1]!); } catch {} }
      if (product) {
        const money = (n: number) => '₹' + Number(n).toLocaleString('en-IN');
        if (auction && isBidAdviceQuestion(question)) {
          const cur = Number(auction.currentBid) || 0;
          const inc = Number(auction.minIncrement) || 0;
          const minNext = Number(auction.minNextBid) || cur + inc;
          const lines = [
            `Recommended bid: ${money(minNext)} — the current bid is ${money(cur)}${inc ? ` plus the ${money(inc)} minimum increment` : ''}.`,
          ];
          if (inc > 0) lines.push(`Safe range: ${money(minNext)}–${money(minNext + inc * 2)}.`);
          const nBids = Number(auction.bidCount) || 0;
          const nBidders = Number(auction.bidderCount) || 0;
          lines.push(nBids > 0
            ? `${nBids} bid${nBids === 1 ? '' : 's'} from ${nBidders} bidder${nBidders === 1 ? '' : 's'} so far.`
            : 'No bids yet — you\'d be the first bidder.');
          if (typeof auction.timeLeftMs === 'number') {
            if (auction.timeLeftMs <= 0) lines.push('Bidding has closed.');
            else {
              lines.push(`Time left: ${formatTimeLeft(auction.timeLeftMs)}.`);
              if (auction.timeLeftMs < 120000) lines.push('Bids in the last 2 minutes extend the auction by 2 minutes.');
            }
          }
          if (Number(auction.buyNow) > 0) lines.push(`Buy Now is ${money(Number(auction.buyNow))} if you want it guaranteed.`);
          return JSON.stringify({ answer: `(offline)\n${lines.join('\n')}` });
        }
        const desc = String(product.description || '');
        const qWords = question.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
        let specsObj: Record<string, any> | null = null;
        if (product.specs) {
          try { specsObj = typeof product.specs === 'string' ? JSON.parse(product.specs) : product.specs; } catch { specsObj = null; }
        }
        if (specsObj && typeof specsObj === 'object') {
          const hit = Object.entries(specsObj).find(([k, v]) =>
            qWords.some((w) => k.toLowerCase().includes(w) || String(v).toLowerCase().includes(w)));
          if (hit) return JSON.stringify({ answer: `${hit[0]}: ${hit[1]}` });
        }
        if (/condition|new|used|refurb/.test(question.toLowerCase())) {
          return JSON.stringify({ answer: "The listing doesn't state the item's condition. Ask the seller to confirm before bidding." });
        }
        const sentences = desc.split(/[.!?\n]/).map((s: string) => s.trim()).filter(Boolean);
        const relevant = sentences.find((s: string) => qWords.some((w) => s.toLowerCase().includes(w)));
        if (relevant) return JSON.stringify({ answer: relevant });
        const short = sentences.filter((s: string) => s.split(/\s+/).length >= 4).slice(0, 2).join('. ');
        return JSON.stringify({
          answer: short
            ? `I couldn't find that in the listing. ${short}.`
            : "I couldn't find that in the listing. Ask the seller for that detail.",
        });
      }
    }
    // Shopping assistant over catalogue
    if (system.includes('Catalogue:') || system.includes('shopping assistant')) {
      const cm = system.match(/Catalogue:\s*(\[.*\])/s);
      let catalog: any[] = [];
      if (cm) { try { catalog = JSON.parse(cm[1]!); } catch {} }
      const q = last.toLowerCase();
      const words = q.split(/\W+/).filter((w) => w.length > 2);
      const matched = catalog.filter((p) => words.some((w) => String(p.title || '').toLowerCase().includes(w) || String(p.category || '').toLowerCase().includes(w))).slice(0, 5);
      const ids = matched.map((p) => p.id);
      const answer = matched.length
        ? `Here are some matching items: ${matched.map((p) => p.title).join(', ')}.`
        : 'I could not find matching products in the catalogue; try a different query.';
      return JSON.stringify({ answer: `(offline) ${answer}`, productIds: ids });
    }
    // Listing assistant
    if (system.includes('product listing assistant')) {
      const lines = last.split('\n').map((l) => l.trim()).filter(Boolean);
      const title = (lines[0] ?? '').slice(0, 80) || 'New Product';
      const lower = last.toLowerCase();
      const catHints: Record<string, string> = {
        sofa: 'furniture', chair: 'furniture', table: 'furniture', bed: 'furniture',
        phone: 'electronics', laptop: 'electronics', monitor: 'electronics', headphones: 'electronics', watch: 'electronics',
        shoe: 'fashion', jacket: 'fashion', saree: 'fashion', handbag: 'fashion',
        kitchen: 'home-kitchen', coffee: 'home-kitchen', fryer: 'home-kitchen', blender: 'home-kitchen', vacuum: 'home-kitchen',
        cricket: 'sports', yoga: 'sports', dumbbell: 'sports', treadmill: 'sports', bicycle: 'sports',
      };
      let catSlug: string | null = null;
      for (const [k, v] of Object.entries(catHints)) {
        if (lower.includes(k)) { catSlug = v; break; }
      }
      const tagSet = new Set(last.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
      const tags = Array.from(tagSet).slice(0, 6);
      return JSON.stringify({ title, description: last, category: catSlug, tags });
    }
    // Generic fallback
    return JSON.stringify({ answer: `I couldn't reach a model. Here's a keyword-based reply: ${last.slice(0, 120)}` });
  },
  async embed(text) { return hashEmbed(text); },
};

// ---- OpenAI-compatible provider ----
function makeOpenAI(baseUrl: string, apiKey: string): AIProvider {
  const root = baseUrl.replace(/\/$/, '');
  return {
    name: 'openai',
    async chat(messages, opts) {
      const res = await fetch(`${root}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({
          model: config.ai.chatModel,
          messages,
          ...(opts?.json ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`openai ${res.status}`);
      const data = await res.json() as any;
      return data.choices?.[0]?.message?.content ?? '';
    },
    async embed(text) {
      const res = await fetch(`${root}/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({ model: config.ai.embedModel, input: text }),
      });
      if (!res.ok) throw new Error(`embed ${res.status}`);
      const data = await res.json() as any;
      return data.data?.[0]?.embedding ?? hashEmbed(text);
    },
  };
}

let cached: AIProvider | null = null;

export function getAIProvider(): AIProvider {
  if (cached) return cached;
  const provider = config.ai.provider;
  if (provider === 'heuristic') { cached = heuristic; return cached; }
  if (provider === 'openai') {
    if (!config.ai.baseUrl) throw new Error('AI_BASE_URL required for openai provider');
    cached = makeOpenAI(config.ai.baseUrl, config.ai.apiKey);
    return cached;
  }
  if (provider === 'ollama') {
    cached = makeOpenAI(config.ai.baseUrl || 'http://127.0.0.1:11434/v1', config.ai.apiKey);
    return cached;
  }
  // auto
  if (config.ai.baseUrl) {
    cached = makeOpenAI(config.ai.baseUrl, config.ai.apiKey);
  } else {
    cached = heuristic;
  }
  return cached;
}

export async function safeChat(messages: ChatMessage[], opts?: { json?: boolean }): Promise<string | null> {
  try {
    const p = getAIProvider();
    return await withTimeout(p.chat(messages, opts), config.ai.timeoutMs);
  } catch (e) {
    console.warn('[ai] chat failed:', (e as Error).message);
    return null;
  }
}

export async function safeEmbed(text: string): Promise<number[]> {
  try {
    const p = getAIProvider();
    return await withTimeout(p.embed(text), config.ai.timeoutMs);
  } catch (e) {
    console.warn('[ai] embed failed:', (e as Error).message);
    return hashEmbed(text);
  }
}

export { hashEmbed };