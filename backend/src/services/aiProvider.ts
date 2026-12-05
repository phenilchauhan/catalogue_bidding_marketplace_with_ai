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

const heuristic: AIProvider = {
  name: 'heuristic',
  async chat(messages) {
    const last = messages[messages.length - 1]?.content ?? '';
    const system = messages[0]?.content ?? '';
    // Q&A over a product
    if (/Product:\s*\{/.test(last) && /Question:/i.test(last)) {
      const qm = last.match(/Question:\s*(.*)$/is);
      const question = (qm && qm[1] ? qm[1] : last).trim();
      const pm = last.match(/Product:\s*(\{.*\})/is);
      let product: any = null;
      if (pm) { try { product = JSON.parse(pm[1]!); } catch {} }
      if (product) {
        const desc = String(product.description || '');
        const specs = typeof product.specs === 'string' ? product.specs : JSON.stringify(product.specs || '');
        const haystack = (desc + ' ' + specs).toLowerCase();
        const qWords = question.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
        const sentences = desc.split(/[.!?\n]/).map((s: string) => s.trim()).filter(Boolean);
        const relevant = sentences.find((s: string) => qWords.some((w) => s.toLowerCase().includes(w)));
        const summary = [
          product.title ? `Title: ${product.title}` : '',
          desc ? `Description: ${desc}` : 'No description available.',
          specs && specs !== '""' && specs !== 'null' ? `Specs: ${specs}` : '',
          product.category_name ? `Category: ${product.category_name}` : '',
        ].filter(Boolean).join(' ');
        const ans = relevant ? relevant : `I'm running in offline mode. ${summary}`;
        return JSON.stringify({ answer: `(offline) ${ans}` });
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
      const title = (last.split('\n')[0] || '').slice(0, 80) || 'New Product';
      const tags = last.toLowerCase().split(/\W+/).filter((w) => w.length > 3).slice(0, 6);
      return JSON.stringify({ title, description: last, category: null, tags });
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