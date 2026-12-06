import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import WinsList from '../components/WinsList';
import OrdersList, { orderStatusColor, orderStatusLabel } from '../components/OrdersList';
import ProfileForm from '../components/ProfileForm';

type Tab = 'overview' | 'wins' | 'orders' | 'profile';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'wins', label: 'My Wins' },
  { id: 'orders', label: 'My Orders' },
  { id: 'profile', label: 'Profile' },
];

function timeLeft(endsAt: string): string {
  const ms = new Date(endsAt).getTime() - Date.now();
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'Time up';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}

export default function AccountPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const initial = (params.get('tab') as Tab) || 'overview';
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === initial) ? initial : 'overview');

  useEffect(() => {
    setParams(tab === 'overview' ? {} : { tab }, { replace: true });
  }, [tab, setParams]);

  const winsQ = useQuery({ queryKey: ['wins'], queryFn: () => api('/orders/wins') });
  const ordersQ = useQuery({ queryKey: ['orders'], queryFn: () => api('/orders') });
  const bidsQ = useQuery({ queryKey: ['myBids'], queryFn: () => api('/bids/mine') });

  const wins: any[] = winsQ.data?.wins || [];
  const orders: any[] = ordersQ.data?.orders || [];
  const liveBids: any[] = bidsQ.data?.bids || [];

  const unpaidWins = wins.filter((w) => !w.paid && w.winner_id === w.user_id && (w.product_status === 'sold' || w.product_status === 'ended' || !!w.provisional));
  const missingContact = !user?.phone || !user?.address;

  return (
    <div className="max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold text-slate-900">My Account</h1>
        <p className="text-sm text-slate-500 mt-0.5">Your wins, orders, live bids and delivery details in one place.</p>
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${tab === t.id ? 'bg-brand-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:border-slate-300'}`}
          >
            {t.label}
            {t.id === 'wins' && unpaidWins.length > 0 && (
              <span className="ml-2 inline-grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-accent-600 text-white text-[11px]">{unpaidWins.length}</span>
            )}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          {missingContact && (
            <div className="card p-4 bg-amber-50 border-amber-200 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm text-amber-800 font-semibold">Add your phone number and delivery address so orders can be delivered.</div>
              <button onClick={() => setTab('profile')} className="btn btn-primary btn-sm">Add details</button>
            </div>
          )}

          {unpaidWins.length > 0 && (
            <div className="card p-5 bg-gradient-to-br from-slate-900 to-slate-800 text-white">
              <div className="text-xs uppercase tracking-wide text-amber-300 font-bold">You have won {unpaidWins.length} auction{unpaidWins.length === 1 ? '' : 's'}</div>
              <div className="mt-1 text-lg font-extrabold">{unpaidWins[0].title}{unpaidWins.length > 1 ? ` +${unpaidWins.length - 1} more` : ''}</div>
              <p className="text-sm text-slate-300 mt-1">Pay now to place your order and confirm delivery.</p>
              <div className="mt-3 flex gap-2 flex-wrap">
                <button onClick={() => setTab('wins')} className="btn btn-accent btn-md">Pay now</button>
                <button onClick={() => setTab('orders')} className="btn btn-ghost btn-md">View orders</button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Auctions won', value: wins.length, onClick: () => setTab('wins') },
              { label: 'Awaiting payment', value: unpaidWins.length, onClick: () => setTab('wins') },
              { label: 'Orders', value: orders.length, onClick: () => setTab('orders') },
              { label: 'Live bids', value: liveBids.length, onClick: () => setTab('overview') },
            ].map((s) => (
              <button key={s.label} onClick={s.onClick} className="card p-4 text-left hover:shadow-[var(--shadow-card-hover)] transition">
                <div className="text-2xl font-extrabold text-slate-900">{s.value}</div>
                <div className="text-xs text-slate-500 mt-0.5">{s.label}</div>
              </button>
            ))}
          </div>

          <section className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-slate-900">Bids in progress</h2>
              <Link to="/" className="text-xs text-brand-600 font-semibold hover:underline">Browse auctions</Link>
            </div>
            {bidsQ.isLoading ? (
              <div className="text-sm text-slate-500">Loading your bids…</div>
            ) : liveBids.length === 0 ? (
              <div className="text-sm text-slate-500">You have no live bids right now.</div>
            ) : (
              <div className="space-y-3">
                {liveBids.map((b: any) => (
                  <div key={b.id} className="flex items-center gap-3">
                    <img src={b.image_url} alt={b.title} className="w-12 h-12 rounded-lg object-cover" />
                    <div className="flex-1 min-w-0">
                      <Link to={`/products/${b.id}`} className="font-semibold text-sm text-slate-900 truncate hover:text-brand-700 block">{b.title}</Link>
                      <div className="text-xs text-slate-500">
                        Your best bid ₹{Number(b.my_best_cents || 0).toLocaleString()} · Current ₹{Number(b.current_bid_cents ?? b.starting_price_cents ?? 0).toLocaleString()} · {timeLeft(b.ends_at)}
                      </div>
                    </div>
                    <span className={`badge ${b.leading ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                      {b.leading ? 'Leading' : 'Outbid'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-slate-900">Recent wins</h2>
              <button onClick={() => setTab('wins')} className="text-xs text-brand-600 font-semibold hover:underline">View all wins</button>
            </div>
            {wins.length === 0 ? (
              <div className="text-sm text-slate-500">No wins yet.</div>
            ) : (
              <div className="space-y-2">
                {wins.slice(0, 3).map((w: any) => (
                  <div key={`${w.id}-${w.user_id}-${w.won_at}`} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-slate-800 truncate">{w.title}</span>
                    <span className={w.paid ? 'text-emerald-600 font-semibold' : 'text-amber-600 font-semibold'}>
                      {w.paid ? 'Order placed' : 'Pay now'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-slate-900">Recent orders</h2>
              <button onClick={() => setTab('orders')} className="text-xs text-brand-600 font-semibold hover:underline">View all orders</button>
            </div>
            {orders.length === 0 ? (
              <div className="text-sm text-slate-500">No orders yet.</div>
            ) : (
              <div className="space-y-2">
                {orders.slice(0, 3).map((o: any) => (
                  <div key={o.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-slate-800">Order #{o.id} · ₹{o.total_cents.toLocaleString()}</span>
                    <span className={`badge ${orderStatusColor[o.status] || 'bg-slate-100 text-slate-700'}`}>{orderStatusLabel[o.status] || o.status}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'wins' && <WinsList />}
      {tab === 'orders' && <OrdersList />}
      {tab === 'profile' && <ProfileForm />}
    </div>
  );
}
