import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from '../lib/api';
import { Link } from 'react-router-dom';

const HERO_IMG = 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=1600&q=80';

function endsLabel(iso: string): string {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? `Ends ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : `Ends ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

export default function Home() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [type, setType] = useState('');
  const [sort, setSort] = useState('newest');
  const [nl, setNl] = useState(false);
  const [nlQuery, setNlQuery] = useState('');
  const nlInputRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  // Keep the catalogue prices current while the page is open: the server
  // broadcasts catalog_changed on every accepted bid and every closure.
  useEffect(() => {
    const s = io({ path: '/socket.io' });
    const refresh = () => qc.invalidateQueries({ queryKey: ['products'] });
    s.on('catalog_changed', refresh);
    s.on('auction_closed', refresh);
    return () => { s.disconnect(); };
  }, [qc]);

  function openAiSearch() {
    setNl(true);
    // Wait for the input to mount/render, then scroll it into view and focus it.
    setTimeout(() => {
      const el = nlInputRef.current;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 50);
  }

  const { data: cats } = useQuery({ queryKey: ['categories'], queryFn: () => api('/products/categories') });
  const { data, isLoading } = useQuery({
    queryKey: ['products', search, category, type, sort],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search) params.set('q', search);
      if (category) params.set('category', category);
      if (type) params.set('type', type);
      if (sort) params.set('sort', sort);
      params.set('limit', '100');
      return api('/products?' + params.toString());
    },
  });

  const [nlResults, setNlResults] = useState<any>(null);
  async function runNl() {
    const r = await api('/ai/nl-search', { method: 'POST', body: JSON.stringify({ query: nlQuery }) });
    setNlResults(r);
  }

  const products = nlResults ? nlResults.products : (data?.products || []);

  return (
    <div className="space-y-8">
      {/* Hero */}
      {!search && !category && !type && !nlResults && (
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-indigo-500 text-white p-8 sm:p-12 shadow-[var(--shadow-elevated)]">
          <div className="absolute inset-0 opacity-20" style={{ backgroundImage: `url(${HERO_IMG})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          <div className="relative max-w-2xl">
            <span className="badge bg-white/20 text-white backdrop-blur">Live auctions · Fixed prices · AI assistant</span>
            <h1 className="mt-4 text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">Bid smart. Win big. Own it today.</h1>
            <p className="mt-3 text-white/80 text-base sm:text-lg">Discover thousands of products, join live auctions ending in minutes, and let AI find exactly what you want.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#catalog" className="btn btn-accent btn-lg">Shop now</a>
              <button onClick={openAiSearch} className="btn bg-white/15 text-white border border-white/30 hover:bg-white/25 btn-lg backdrop-blur">Try AI search</button>
            </div>
          </div>
        </section>
      )}

      {/* Categories */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-slate-900">Shop by category</h2>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
          <button
            onClick={() => setCategory('')}
            className={`shrink-0 px-4 py-2 rounded-full text-sm font-medium transition ${category === '' ? 'bg-brand-600 text-white shadow-sm' : 'bg-white text-slate-700 border border-slate-200 hover:border-brand-300'}`}
          >
            All
          </button>
          {cats?.categories?.map((c: any) => (
            <button
              key={c.slug}
              onClick={() => setCategory(c.slug)}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-medium transition ${category === c.slug ? 'bg-brand-600 text-white shadow-sm' : 'bg-white text-slate-700 border border-slate-200 hover:border-brand-300'}`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </section>

      {/* Filters + search */}
      <section id="catalog" className="card p-4 sm:p-5">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setSearch(q)} placeholder="Search products…" className="input pl-10" />
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          </div>
          <button onClick={() => setSearch(q)} className="btn btn-primary btn-md">Search</button>
          <select value={type} onChange={(e) => setType(e.target.value)} className="input w-auto">
            <option value="">All types</option>
            <option value="fixed">Fixed price</option>
            <option value="auction">Auction</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="input w-auto">
            <option value="newest">Newest</option>
            <option value="price_asc">Price: low → high</option>
            <option value="price_desc">Price: high → low</option>
            <option value="ending_soon">Ending soon</option>
          </select>
          <button onClick={() => setNl((v) => !v)} className="btn btn-ghost btn-md">
            <span className="text-purple-600">✦</span> AI search
          </button>
        </div>
        {nl && (
          <div className="mt-3 flex gap-2 fade-in-up">
            <input ref={nlInputRef} value={nlQuery} onChange={(e) => setNlQuery(e.target.value)} placeholder='e.g. "red leather sofa under 50k"' className="input" />
            <button onClick={runNl} className="btn btn-primary btn-md">Ask AI</button>
            {nlResults && <button onClick={() => setNlResults(null)} className="btn btn-ghost btn-md">Clear</button>}
          </div>
        )}
      </section>

      {/* Results meta */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-slate-900">{nlResults ? 'AI results' : 'All products'}</h2>
        <span className="text-sm text-slate-500">{products.length} items</span>
      </div>

      {/* Grid */}
      {isLoading && !nlResults ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="card p-3">
              <div className="skeleton h-44 w-full mb-3" />
              <div className="skeleton h-4 w-3/4 mb-2" />
              <div className="skeleton h-4 w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {products.map((p: any, i: number) => (
            <Link
              key={p.id}
              to={`/products/${p.id}`}
              className="card-hover group overflow-hidden fade-in-up"
              style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
            >
              <div className="relative overflow-hidden">
                <img src={p.image_url} alt={p.title} className="w-full h-44 sm:h-52 object-cover group-hover:scale-105 transition-transform duration-500" />
                {p.listing_type === 'auction' && (
                  <span className="absolute top-2 left-2 badge bg-accent-600 text-white shadow">AUCTION</span>
                )}
                {p.listing_type === 'fixed' && (
                  <span className="absolute top-2 left-2 badge bg-brand-600 text-white shadow">FIXED</span>
                )}
              </div>
              <div className="p-3 sm:p-4">
                <div className="font-semibold text-sm text-slate-900 line-clamp-2 min-h-[2.5rem]">{p.title}</div>
                <div className="text-xs text-slate-500 mt-1">{p.category_name}</div>
                <div className="mt-2 flex items-end justify-between">
                  <div className="text-brand-700 font-extrabold text-base sm:text-lg">
                    {p.listing_type === 'auction'
                      ? `₹${(p.current_bid_cents ?? p.starting_price_cents).toLocaleString()}`
                      : `₹${p.price_cents.toLocaleString()}`}
                  </div>
                  {p.listing_type === 'auction' && p.ends_at && (
                    <div className="text-xs text-red-600 font-medium">{endsLabel(p.ends_at)}</div>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
      {products.length === 0 && !isLoading && (
        <div className="card p-12 text-center text-slate-500">No products found. Try a different search.</div>
      )}
    </div>
  );
}