import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Link } from 'react-router-dom';

export const orderStatusLabel: Record<string, string> = {
  paid: 'Order placed',
  pending_payment: 'Awaiting payment',
  cancelled: 'Cancelled',
};

export const orderStatusColor: Record<string, string> = {
  paid: 'bg-emerald-100 text-emerald-700',
  pending_payment: 'bg-amber-100 text-amber-700',
  cancelled: 'bg-red-100 text-red-700',
};

/** Every order with its delivery details, used by /orders and the account panel. */
export default function OrdersList() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['orders'], queryFn: () => api('/orders'), retry: 3 });
  const orders = data?.orders || [];

  if (isLoading) return <div className="card p-12 text-center text-slate-500">Loading orders…</div>;
  if (isError) {
    return (
      <div className="card p-12 text-center">
        <div className="text-slate-500 mb-3">Could not load orders.</div>
        <button onClick={() => refetch()} className="btn btn-ghost btn-md">Retry</button>
      </div>
    );
  }
  if (orders.length === 0) {
    return (
      <div className="card p-12 text-center">
        <div className="text-4xl mb-2">📦</div>
        <div className="font-semibold text-slate-700">No orders yet</div>
        <p className="text-sm text-slate-500 mt-1">Paid wins and checkout orders appear here with delivery details.</p>
        <Link to="/" className="btn btn-primary btn-md mt-4 inline-flex">Start shopping</Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((o: any) => (
        <div key={o.id} className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                Order #{o.id}
                {o.win_product_id && <span className="badge bg-brand-50 text-brand-700 normal-case font-semibold">Won auction</span>}
              </div>
              {user?.role === 'admin' && o.user_name && <div className="text-xs text-slate-400 mt-0.5">{o.user_name} · {o.user_email}</div>}
              <div className="text-xs text-slate-500 mt-0.5">{new Date(o.created_at).toLocaleString()}</div>
            </div>
            <span className={`badge ${orderStatusColor[o.status] || 'bg-slate-100 text-slate-700'}`}>
              {orderStatusLabel[o.status] || o.status.replace('_', ' ')}
            </span>
          </div>
          <ul className="mt-3 text-sm text-slate-700 space-y-1">
            {o.items?.map((it: any) => (
              <li key={it.id} className="flex justify-between">
                <span>{it.title_snapshot} × {it.qty}</span>
                <span className="text-slate-500">₹{(it.unit_price_cents * it.qty).toLocaleString()}</span>
              </li>
            ))}
          </ul>
          {(o.ship_name || o.ship_phone || o.ship_address) && (
            <div className="mt-3 rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs text-slate-600">
              <div className="font-semibold text-slate-700 uppercase tracking-wide text-[11px] mb-1">Deliver to</div>
              {o.ship_name && <div>{o.ship_name}</div>}
              {o.ship_phone && <div>{o.ship_phone}</div>}
              {o.ship_address && <div>{o.ship_address}</div>}
            </div>
          )}
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
            <span className="font-extrabold text-slate-900">₹{o.total_cents.toLocaleString()}</span>
            {o.status === 'paid' && o.payment_ref && (
              <div className="text-xs text-slate-500">
                TXN: <span className="font-mono font-semibold text-slate-700">{o.payment_ref}</span>
                {o.payment_method && <span className="ml-2 capitalize">({o.payment_method})</span>}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
