import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Link } from 'react-router-dom';

const STATUSES = ['active', 'sold', 'ended', 'cancelled'] as const;

export default function AdminProducts() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['admin-products'], queryFn: () => api('/products?all=1&limit=200') });
  const products = data?.products || [];

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => api(`/products/${id}`, { method: 'PUT', body: JSON.stringify({ status }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-products'] }),
  });

  const statusColor: Record<string, string> = {
    active: 'bg-emerald-100 text-emerald-700',
    sold: 'bg-blue-100 text-blue-700',
    ended: 'bg-amber-100 text-amber-700',
    cancelled: 'bg-red-100 text-red-700',
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Products</h1>
          <p className="text-sm text-slate-500 mt-0.5">{data?.total ?? products.length} total items</p>
        </div>
        <Link to="/admin/products/new" className="btn btn-primary btn-md">+ New product</Link>
      </div>
      <div className="card overflow-hidden">
        <div className="divide-y divide-slate-100">
          {products.map((p: any) => (
            <div key={p.id} className="p-4 flex flex-wrap items-center gap-3 hover:bg-slate-50 transition">
              <img src={p.image_url} alt={p.title} className="w-12 h-12 object-cover rounded-xl" />
              <div className="flex-1 min-w-[160px]">
                <div className="font-semibold text-slate-900 truncate">{p.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">{p.listing_type} · {p.category_name} · stock {p.stock}</div>
              </div>
              <select
                value={p.status}
                onChange={(e) => updateStatus.mutate({ id: p.id, status: e.target.value })}
                disabled={updateStatus.isPending}
                className={`text-xs font-semibold px-2 py-1.5 rounded-lg border-0 cursor-pointer ${statusColor[p.status] || 'bg-slate-100 text-slate-600'}`}
              >
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <Link to={`/admin/products/${p.id}/edit`} className="btn btn-ghost btn-sm">Edit</Link>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}