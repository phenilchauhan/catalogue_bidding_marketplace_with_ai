import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useNavigate, useParams } from 'react-router-dom';

export default function AdminProductForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;
  const { data: cats } = useQuery({ queryKey: ['categories'], queryFn: () => api('/products/categories') });
  const { data: existing } = useQuery({ queryKey: ['product', id], queryFn: () => api(`/products/${id}`), enabled: isEdit });

  const [form, setForm] = useState<any>({
    title: '', description: '', category_id: '', listing_type: 'fixed', price_cents: '',
    starting_price_cents: '', reserve_price_cents: '', min_increment_cents: '', starts_at: '', ends_at: '', stock: 1, image_url: '', tags: '',
  });
  const [bullets, setBullets] = useState('');

  useEffect(() => {
    if (existing?.product) {
      const p = existing.product;
      const toRupees = (v: any) => (v == null || v === '' ? '' : Number(v) / 100);
      setForm({
        title: p.title, description: p.description, category_id: p.category_id, listing_type: p.listing_type,
        price_cents: toRupees(p.price_cents), starting_price_cents: toRupees(p.starting_price_cents),
        reserve_price_cents: toRupees(p.reserve_price_cents), min_increment_cents: toRupees(p.min_increment_cents),
        starts_at: p.starts_at ? p.starts_at.slice(0, 16).replace(' ', 'T') : '',
        ends_at: p.ends_at ? p.ends_at.slice(0, 16).replace(' ', 'T') : '',
        stock: p.stock, image_url: p.image_url ?? '', tags: Array.isArray(p.tags) ? p.tags.join(', ') : '',
      });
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
    const toPaise = (v: any) => (v === '' || v == null ? null : Math.round(Number(v) * 100));
    if (form.listing_type === 'fixed') payload.price_cents = toPaise(form.price_cents);
    else {
      payload.starting_price_cents = toPaise(form.starting_price_cents);
      payload.reserve_price_cents = toPaise(form.reserve_price_cents);
      payload.min_increment_cents = toPaise(form.min_increment_cents);
      payload.starts_at = form.starts_at ? form.starts_at.replace('T', ' ') + ':00' : null;
      payload.ends_at = form.ends_at ? form.ends_at.replace('T', ' ') + ':00' : null;
      if (form.price_cents) payload.price_cents = toPaise(form.price_cents); // buy-now
    }
    save.mutate(payload);
  }

  return (
    <form onSubmit={submit} className="space-y-3 max-w-2xl">
      <h1 className="text-xl font-bold">{isEdit ? 'Edit' : 'New'} Product</h1>
      <div className="border rounded p-3 bg-purple-50">
        <div className="text-sm font-semibold mb-1">Seller listing assistant (AI)</div>
        <textarea value={bullets} onChange={(e) => setBullets(e.target.value)} placeholder="Bullet points..." className="border w-full px-2 py-1 rounded text-sm" rows={3} />
        <button type="button" onClick={() => assist.mutate()} className="mt-1 text-sm bg-purple-600 text-white px-3 py-1 rounded">Generate</button>
      </div>
      <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title" className="border w-full px-3 py-2 rounded" required />
      <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" className="border w-full px-3 py-2 rounded" rows={4} required />
      <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="border w-full px-3 py-2 rounded" required>
        <option value="">Category</option>
        {cats?.categories?.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select value={form.listing_type} onChange={(e) => setForm({ ...form, listing_type: e.target.value })} className="border w-full px-3 py-2 rounded">
        <option value="fixed">Fixed price</option>
        <option value="auction">Auction</option>
      </select>
      {form.listing_type === 'fixed' ? (
        <input value={form.price_cents} onChange={(e) => setForm({ ...form, price_cents: e.target.value })} placeholder="Price (₹)" className="border w-full px-3 py-2 rounded" required />
      ) : (
        <>
          <input value={form.starting_price_cents} onChange={(e) => setForm({ ...form, starting_price_cents: e.target.value })} placeholder="Starting price (₹)" className="border w-full px-3 py-2 rounded" required />
          <input value={form.reserve_price_cents} onChange={(e) => setForm({ ...form, reserve_price_cents: e.target.value })} placeholder="Reserve price (₹)" className="border w-full px-3 py-2 rounded" />
          <input value={form.min_increment_cents} onChange={(e) => setForm({ ...form, min_increment_cents: e.target.value })} placeholder="Min increment (₹)" className="border w-full px-3 py-2 rounded" required />
          <input value={form.price_cents} onChange={(e) => setForm({ ...form, price_cents: e.target.value })} placeholder="Buy-now price (₹, optional)" className="border w-full px-3 py-2 rounded" />
          <input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} className="border w-full px-3 py-2 rounded" required />
          <input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} className="border w-full px-3 py-2 rounded" required />
        </>
      )}
      <input value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="Stock" className="border w-full px-3 py-2 rounded" />
      <input value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} placeholder="Image URL" className="border w-full px-3 py-2 rounded" />
      <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags (comma separated)" className="border w-full px-3 py-2 rounded" />
      <button disabled={save.isPending} className="bg-blue-600 text-white px-4 py-2 rounded">Save</button>
      {save.isError && <div className="text-red-600 text-sm">{(save.error as Error).message}</div>}
    </form>
  );
}