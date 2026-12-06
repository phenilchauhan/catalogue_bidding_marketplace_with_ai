import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Link } from 'react-router-dom';
import PaymentDialog, { type PaymentMethod } from './PaymentDialog';
import { showToast } from '../lib/toast';

/**
 * The customer's complete win history: every auction won is kept forever,
 * including wins whose order was already placed and wins from re-listed items.
 */
export default function WinsList() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['wins'], queryFn: () => api('/orders/wins'), retry: 3 });
  const wins = data?.wins || [];
  const [methodFor, setMethodFor] = useState<number | null>(null);
  const [success, setSuccess] = useState<{ ref: string; method: string } | null>(null);

  const missingContact = !user?.phone || !user?.address;

  const pay = useMutation({
    mutationFn: async ({ productId, method, transactionId }: { productId: number; method: PaymentMethod; transactionId?: string }) => {
      const d: any = await api(`/orders/pay-win/${productId}`, { method: 'POST', body: JSON.stringify({}) });
      const r: any = await api(`/orders/${d.orderId}/pay`, { method: 'POST', body: JSON.stringify({ payment_method: method, transaction_id: transactionId }) });
      return r;
    },
    onSuccess: (d: any) => {
      setMethodFor(null);
      setSuccess({ ref: d?.payment_ref || '', method: d?.payment_method || '' });
      qc.invalidateQueries({ queryKey: ['wins'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (e: any) => showToast(e?.message || 'Payment failed', 'error'),
  });

  if (isLoading) return <div className="card p-12 text-center text-slate-500">Loading wins…</div>;
  if (isError) {
    return (
      <div className="card p-12 text-center">
        <div className="text-slate-500 mb-3">Could not load wins.</div>
        <button onClick={() => refetch()} className="btn btn-ghost btn-md">Retry</button>
      </div>
    );
  }
  if (wins.length === 0) {
    return (
      <div className="card p-12 text-center">
        <div className="text-4xl mb-2">🏆</div>
        <div className="font-semibold text-slate-700">No wins yet</div>
        <p className="text-sm text-slate-500 mt-1">Auctions you win will appear here with a “Pay now” action.</p>
        <Link to="/" className="btn btn-primary btn-md mt-4 inline-flex">Browse auctions</Link>
      </div>
    );
  }

  return (
    <>
      <PaymentDialog
        open={methodFor !== null}
        pending={pay.isPending}
        onCancel={() => setMethodFor(null)}
        onPay={(method, transactionId) => { if (methodFor !== null) pay.mutate({ productId: methodFor, method, transactionId }); }}
      />

      {success && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-[var(--shadow-elevated)] fade-in-up">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center text-2xl mx-auto">✓</div>
            <h2 className="text-lg font-bold text-center mt-3 text-slate-900">Order placed</h2>
            <p className="text-xs text-slate-500 text-center mt-1">We will deliver to the address saved in your account.</p>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="font-semibold capitalize">{success.method}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Transaction ID</span><span className="font-mono font-semibold text-slate-900">{success.ref}</span></div>
            </div>
            <button onClick={() => setSuccess(null)} className="btn btn-primary btn-md w-full mt-5">Close</button>
          </div>
        </div>
      )}

      {missingContact && (
        <div className="card p-4 mb-4 bg-amber-50 border-amber-200">
          <div className="text-sm text-amber-800 font-semibold">Add your phone number and delivery address to pay for a win.</div>
          <Link to="/account?tab=profile" className="text-sm text-brand-700 font-semibold hover:underline">Update delivery details →</Link>
        </div>
      )}

      <div className="space-y-3">
        {wins.map((w: any) => {
          const payable =
            !w.paid &&
            w.winner_id != null &&
            w.winner_id === w.user_id &&
            (w.product_status === 'sold' || w.product_status === 'ended' || !!w.provisional);
          return (
            <div key={`${w.id}-${w.user_id}-${w.won_at}`} className="card p-4 flex items-center gap-4">
              <img src={w.image_url} alt={w.title} className="w-16 h-16 object-cover rounded-xl" />
              <div className="flex-1 min-w-0">
                {user?.role === 'admin' && w.winner_name && (
                  <div className="text-xs text-slate-400 mb-0.5">Winner: {w.winner_name}{w.winner_email ? ` · ${w.winner_email}` : ''}</div>
                )}
                <div className="font-semibold text-slate-900 truncate">{w.title}</div>
                <div className="text-sm text-slate-500">Winning bid: <span className="font-bold text-brand-700">₹{w.current_bid_cents.toLocaleString()}</span></div>
                {w.won_at && <div className="text-xs text-slate-400">Won on {new Date(w.won_at).toLocaleString()}</div>}
                {w.paid ? (
                  <div className="text-xs text-emerald-600 font-semibold mt-1">
                    Order placed · Order #{w.orderId}{w.payment_ref ? ` · TXN ${w.payment_ref}` : ''}{w.payment_method ? ` · ${w.payment_method}` : ''}
                  </div>
                ) : payable ? (
                  <div className="text-xs text-amber-700 font-semibold mt-1">
                    🎉 You won! {w.provisional ? 'Auction time is up — ' : ''}Pay now to place your order.
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 mt-1">This auction was re-listed — payment window closed.</div>
                )}
              </div>
              {w.paid ? (
                <div className="flex flex-col items-end gap-1">
                  <span className="badge bg-emerald-100 text-emerald-700">Order placed</span>
                  <Link to="/orders" className="text-xs text-brand-600 hover:underline">View order</Link>
                </div>
              ) : payable ? (
                missingContact ? (
                  <Link to="/account?tab=profile" className="btn btn-ghost btn-sm whitespace-nowrap">Add address</Link>
                ) : (
                  <button onClick={() => setMethodFor(w.id)} disabled={pay.isPending} className="btn btn-accent btn-sm whitespace-nowrap">Pay now</button>
                )
              ) : (
                <span className="badge bg-slate-100 text-slate-500">Payment closed</span>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
