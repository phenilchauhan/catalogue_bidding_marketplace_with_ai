import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useNavigate, useParams } from 'react-router-dom';

const BID_DURATIONS = [2, 5, 10, 15, 20];

// Auction times are stored as UTC (mysql2 runs with timezone: 'Z').
function toSqlDateTime(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function nearestBidDuration(msLeft: number): string {
  const mins = Math.round(msLeft / 60000);
  return String(BID_DURATIONS.reduce((a, b) => (Math.abs(b - mins) < Math.abs(a - mins) ? b : a)));
}

export default function AdminProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { data: cats } = useQuery({ queryKey: ['categories'], queryFn: () => api('/products/categories') });
  const { data: existing } = useQuery({ queryKey: ['product', id], queryFn: () => api(`/products/${id}`), enabled: isEdit });

  const [form, setForm] = useState<any>({
    title: '', description: '', category_id: '', listing_type: 'fixed', price_cents: '',
    starting_price_cents: '', reserve_price_cents: '', min_increment_cents: '', stock: 1, image_url: '', tags: '',
  });
  const [bidDuration, setBidDuration] = useState('20');
  const [initialBidDuration, setInitialBidDuration] = useState('20');
  const [bullets, setBullets] = useState('');

  useEffect(() => {
    if (existing?.product) {
      const p = existing.product;
      setForm({
        title: p.title, description: p.description, category_id: p.category_id, listing_type: p.listing_type,
        price_cents: p.price_cents ?? '', starting_price_cents: p.starting_price_cents ?? '',
        reserve_price_cents: p.reserve_price_cents ?? '', min_increment_cents: p.min_increment_cents ?? '',
        stock: p.stock, image_url: p.image_url ?? '', tags: Array.isArray(p.tags) ? p.tags.join(', ') : '',
      });
      const dur = p.listing_type === 'auction' && p.ends_at
        ? nearestBidDuration(new Date(p.ends_at).getTime() - Date.now())
        : '20';
      setBidDuration(dur);
      setInitialBidDuration(dur);
    }
  }, [existing]);

  const save = useMutation({
    mutationFn: (payload: any) => isEdit ? api(`/products/${id}`, { method: 'PUT', body: JSON.stringify(payload) }) : api('/products', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => navigate('/admin/products'),
  });

  const assist = useMutation({
    mutationFn: () => api('/ai/listing-assistant', { method: 'POST', body: JSON.stringify({ bullets }) }),
    onSuccess: (d: any) => {
      setForm((f: any) => ({ ...f, title: d.title || f.title, description: d.description || f.description, category_id: d.category_id || f.category_id, tags: (d.tags || []).join(', ') }));
    },
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload: any = {
      title: form.title, description: form.description, category_id: Number(form.category_id),
      listing_type: form.listing_type, stock: Number(form.stock),
      image_url: form.image_url || null,
      tags: form.tags ? form.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : null,
    };
    const toNum = (v: any) => (v === '' || v == null ? null : Number(v));
    if (form.listing_type === 'fixed') payload.price_cents = toNum(form.price_cents);
    else {
      payload.starting_price_cents = toNum(form.starting_price_cents);
      payload.reserve_price_cents = toNum(form.reserve_price_cents);
      payload.min_increment_cents = toNum(form.min_increment_cents);
      if (form.price_cents) payload.price_cents = toNum(form.price_cents); // buy-now
      // Bid timing: the auction ends N minutes from now. Only touch the times
      // when creating, converting a fixed listing, or changing the timing.
      const needsTiming = !isEdit
        || !existing?.product?.ends_at
        || existing?.product?.listing_type !== 'auction'
        || bidDuration !== initialBidDuration;
      if (needsTiming) {
        const now = new Date();
        const endsAt = new Date(now.getTime() + Number(bidDuration) * 60000);
        payload.starts_at = toSqlDateTime(now);
        payload.ends_at = toSqlDateTime(endsAt);
        payload.original_ends_at = payload.ends_at;
        if (isEdit && existing?.product?.status === 'ended') payload.status = 'active';
      }
    }
    save.mutate(payload);
  }

  return (
    <form onSubmit={submit} className="space-y-3 max-w-2xl">
      <h1 className="text-2xl font-extrabold text-slate-900 mb-2">{isEdit ? 'Edit' : 'New'} product</h1>
      <div className="card p-4 bg-purple-50/60 border-purple-100">
        <div className="text-sm font-semibold mb-1">Seller listing assistant (AI)</div>
        <textarea value={bullets} onChange={(e) => setBullets(e.target.value)} placeholder="Bullet points..." className="input text-sm" rows={3} />
        <button type="button" onClick={() => assist.mutate()} className="mt-1 btn btn-primary btn-sm">Generate</button>
      </div>
      <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" className="input" required />
      <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" className="input" rows={4} required />
      <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="input" required>
        <option value="">Category</option>
        {cats?.categories?.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select value={form.listing_type} onChange={(e) => setForm({ ...form, listing_type: e.target.value })} className="input">
        <option value="fixed">Fixed price</option>
        <option value="auction">Auction</option>
      </select>
      {form.listing_type === 'fixed' ? (
        <input value={form.price_cents} onChange={(e) => setForm({ ...form, price_cents: e.target.value })} placeholder="Price (₹)" className="input" required />
      ) : (
        <>
          <input value={form.starting_price_cents} onChange={(e) => setForm({ ...form, starting_price_cents: e.target.value })} placeholder="Starting price (₹)" className="input" required />
          <input value={form.reserve_price_cents} onChange={(e) => setForm({ ...form, reserve_price_cents: e.target.value })} placeholder="Reserve price (₹)" className="input" />
          <input value={form.min_increment_cents} onChange={(e) => setForm({ ...form, min_increment_cents: e.target.value })} placeholder="Min increment (₹)" className="input" required />
          <input value={form.price_cents} onChange={(e) => setForm({ ...form, price_cents: e.target.value })} placeholder="Buy-now price (₹, optional)" className="input" />
          <label className="block">
            <span className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Bid timing</span>
            <select value={bidDuration} onChange={(e) => setBidDuration(e.target.value)} className="input mt-1">
              {BID_DURATIONS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
            <span className="text-xs text-slate-400">Auction ends {bidDuration} minutes after saving.</span>
          </label>
        </>
      )}
      <input value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="Stock" className="input" />
      <input value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} placeholder="Image URL" className="input" />
      <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags (comma separated)" className="input" />
      <button disabled={save.isPending} className="btn btn-primary btn-md">Save</button>
      {save.isError && <div className="text-red-600 text-sm">{(save.error as Error).message}</div>}
    </form>
  );
}