import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { Link } from 'react-router-dom';

export default function Home() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [type, setType] = useState('');
  const [sort, setSort] = useState('newest');
  const [nl, setNl] = useState(false);
  const [nlQuery, setNlQuery] = useState('');

  const { data: cats } = useQuery({ queryKey: ['categories'], queryFn: () => api('/products/categories') });
  const { data, isLoading } = useQuery({
    queryKey: ['products', search, category, type, sort],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search) params.set('q', search);
      if (category) params.set('category', category);
      if (type) params.set('type', type);
      if (sort) params.set('sort', sort);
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
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setSearch(q)} placeholder="Search..." className="border px-3 py-2 rounded flex-1 min-w-[200px]" />
        <button onClick={() => setSearch(q)} className="bg-blue-600 text-white px-4 py-2 rounded">Search</button>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="border px-2 py-2 rounded">
          <option value="">All categories</option>
          {cats?.categories?.map((c: any) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} className="border px-2 py-2 rounded">
          <option value="">All types</option>
          <option value="fixed">Fixed</option>
          <option value="auction">Auction</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="border px-2 py-2 rounded">
          <option value="newest">Newest</option>
          <option value="price_asc">Price asc</option>
          <option value="price_desc">Price desc</option>
          <option value="ending_soon">Ending soon</option>
        </select>
        <button onClick={() => setNl(!nl)} className="text-sm text-purple-600">AI search</button>
      </div>
      {nl && (
        <div className="mb-4 flex gap-2">
          <input value={nlQuery} onChange={(e) => setNlQuery(e.target.value)} placeholder='e.g. "red leather sofa under 50k"' className="border px-3 py-2 rounded flex-1" />
          <button onClick={runNl} className="bg-purple-600 text-white px-4 py-2 rounded">Ask AI</button>
          {nlResults && <button onClick={() => setNlResults(null)} className="text-sm">Clear</button>}
        </div>
      )}
      {isLoading && !nlResults ? <div>Loading...</div> : null}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {products.map((p: any) => (
          <Link key={p.id} to={`/products/${p.id}`} className="border rounded overflow-hidden hover:shadow">
            <img src={p.image_url} alt={p.title} className="w-full h-40 object-cover" />
            <div className="p-3">
              <div className="font-medium text-sm line-clamp-2">{p.title}</div>
              <div className="text-xs text-gray-500">{p.category_name}</div>
              <div className="mt-1 font-semibold">
                {p.listing_type === 'auction'
                  ? `Bid: ₹${((p.current_bid_cents ?? p.starting_price_cents) / 100).toLocaleString()}`
                  : `₹${(p.price_cents / 100).toLocaleString()}`}
              </div>
              {p.listing_type === 'auction' && p.ends_at && (
                <div className="text-xs text-red-600">Ends {new Date(p.ends_at).toLocaleTimeString()}</div>
              )}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}