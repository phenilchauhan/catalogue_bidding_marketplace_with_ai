import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useEffect, useState, useRef } from 'react';
import { api } from '../lib/api';
import { io } from 'socket.io-client';
import { useAuth } from '../lib/auth';

export default function ProductPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [bid, setBid] = useState('');
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState(Date.now());
  const socketRef = useRef<any>(null);

  const { data, isLoading } = useQuery({ queryKey: ['product', id], queryFn: () => api(`/products/${id}`) });
  const { data: similar } = useQuery({ queryKey: ['similar', id], queryFn: () => api(`/ai/similar/${id}`) });
  const [guidance, setGuidance] = useState<any>(null);
  const [qa, setQa] = useState('');
  const [qaAns, setQaAns] = useState('');

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const s = io({ path: '/socket.io' });
    socketRef.current = s;
    s.emit('join', Number(id));
    s.on('bid', () => {
      qc.invalidateQueries({ queryKey: ['product', id] });
    });
    s.on('auction_closed', () => {
      qc.invalidateQueries({ queryKey: ['product', id] });
    });
    return () => { s.emit('leave', Number(id)); s.disconnect(); };
  }, [id, qc]);

  const placeBid = useMutation({
    mutationFn: (amount: number) => api(`/bids/${id}`, { method: 'POST', body: JSON.stringify({ amount_cents: amount }) }),
    onSuccess: (d: any) => {
      setMsg(d.extended ? 'Bid placed — auction extended!' : 'Bid placed!');
      setBid('');
      qc.invalidateQueries({ queryKey: ['product', id] });
    },
    onError: (e: any) => setMsg(e.message),
  });

  if (isLoading) return <div>Loading...</div>;
  const p = data?.product;
  if (!p) return <div>Not found</div>;

  const isAuction = p.listing_type === 'auction';
  const currentBid = p.current_bid_cents ?? p.starting_price_cents;
  const minInc = p.min_increment_cents || 0;
  const minBid = currentBid + minInc;
  const endsAt = p.ends_at ? new Date(p.ends_at).getTime() : null;
  const closed = p.status !== 'active' || (endsAt && now >= endsAt);
  const remaining = endsAt ? Math.max(0, endsAt - now) : 0;
  const mm = Math.floor(remaining / 60000);
  const ss = Math.floor((remaining % 60000) / 1000);

  async function loadGuidance() {
    const g = await api('/ai/price-guidance', { method: 'POST', body: JSON.stringify({ productId: Number(id) }) });
    setGuidance(g);
  }
  async function askQa() {
    const r = await api('/ai/qa', { method: 'POST', body: JSON.stringify({ productId: Number(id), question: qa }) });
    setQaAns(r.answer);
  }

  return (
    <div className="grid md:grid-cols-2 gap-6">
      <div>
        <img src={p.image_url} alt={p.title} className="w-full rounded" />
        {isAuction && (
          <div className="mt-4 p-4 border rounded bg-gray-50">
            <div className="text-sm text-gray-500">Current bid</div>
            <div className="text-2xl font-bold">₹{(currentBid / 100).toLocaleString()}</div>
            <div className="text-sm">Min increment: ₹{(minInc / 100).toLocaleString()}</div>
            {endsAt && !closed && <div className="text-lg font-mono text-red-600 mt-2">{mm}:{ss.toString().padStart(2, '0')} remaining</div>}
            {closed && <div className="text-red-600 font-bold mt-2">Auction closed</div>}
            {p.status === 'sold' && p.winner_id === user?.id && (
              <div className="mt-2 text-green-600 font-bold">You won! <a href={`/wins`} className="underline">Pay now</a></div>
            )}
            {!closed && user && (
              <div className="mt-3 flex gap-2">
                <input type="number" value={bid} onChange={(e) => setBid(e.target.value)} placeholder={`Min ${minBid / 100}`} className="border px-2 py-1 rounded flex-1" />
                <button onClick={() => placeBid.mutate(Number(bid) * 100)} disabled={placeBid.isPending} className="bg-blue-600 text-white px-4 py-1 rounded">Bid</button>
              </div>
            )}
            {msg && <div className="mt-2 text-sm text-blue-600">{msg}</div>}
          </div>
        )}
        {!isAuction && (
          <div className="mt-4 p-4 border rounded">
            <div className="text-2xl font-bold">₹{(p.price_cents / 100).toLocaleString()}</div>
            {user && <button onClick={async () => { await api('/cart', { method: 'POST', body: JSON.stringify({ product_id: p.id, qty: 1 }) }); alert('Added to cart'); }} className="mt-2 bg-blue-600 text-white px-4 py-2 rounded">Add to cart</button>}
          </div>
        )}
        {isAuction && p.price_cents && (
          <div className="mt-2 text-sm">Buy Now: ₹{(p.price_cents / 100).toLocaleString()} <button onClick={async () => { await api('/cart', { method: 'POST', body: JSON.stringify({ product_id: p.id, qty: 1 }) }); alert('Added to cart'); }} className="ml-2 bg-green-600 text-white px-3 py-1 rounded text-xs">Buy Now</button></div>
        )}
      </div>
      <div>
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <div className="text-sm text-gray-500 mb-2">{p.category_name}</div>
        <p className="mb-4">{p.description}</p>
        {p.specs && <pre className="text-xs bg-gray-100 p-2 rounded mb-4">{JSON.stringify(p.specs, null, 2)}</pre>}
        <div className="flex gap-2 mb-4">
          <button onClick={loadGuidance} className="text-sm text-purple-600">Price guidance</button>
        </div>
        {guidance && (
          <div className="p-3 border rounded mb-4 bg-purple-50">
            <div className="font-semibold">Verdict: {guidance.verdict}</div>
            <div className="text-sm">{guidance.reasoning}</div>
          </div>
        )}
        <h2 className="font-semibold mt-4">Bid history</h2>
        <ul className="text-sm">
          {data?.bids?.map((b: any) => (
            <li key={b.id} className="flex justify-between border-b py-1">
              <span>{b.bidder}</span>
              <span>₹{(b.amount_cents / 100).toLocaleString()}</span>
              <span className="text-gray-400">{new Date(b.created_at).toLocaleTimeString()}</span>
            </li>
          ))}
        </ul>
        <h2 className="font-semibold mt-4">Similar items</h2>
        <div className="grid grid-cols-2 gap-2">
          {similar?.products?.map((s: any) => (
            <a key={s.id} href={`/products/${s.id}`} className="border rounded p-2 text-xs">
              <div className="font-medium">{s.title}</div>
              <div>₹{((s.current_bid_cents ?? s.price_cents ?? s.starting_price_cents) / 100).toLocaleString()}</div>
            </a>
          ))}
        </div>
        <h2 className="font-semibold mt-4">Ask a question</h2>
        <div className="flex gap-2">
          <input value={qa} onChange={(e) => setQa(e.target.value)} className="border px-2 py-1 rounded flex-1" />
          <button onClick={askQa} className="bg-gray-200 px-3 py-1 rounded">Ask</button>
        </div>
        {qaAns && <div className="mt-2 text-sm bg-gray-100 p-2 rounded">{qaAns}</div>}
      </div>
    </div>
  );
}