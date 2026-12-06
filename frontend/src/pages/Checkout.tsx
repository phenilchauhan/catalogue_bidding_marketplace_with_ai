import { useEffect, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useNavigate, Link } from 'react-router-dom';
import PaymentDialog, { type PaymentMethod } from '../components/PaymentDialog';
import { useAuth } from '../lib/auth';

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const { data } = useQuery({ queryKey: ['cart'], queryFn: () => api('/cart') });
  const [orderId, setOrderId] = useState<number | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payOpen, setPayOpen] = useState(false);
  const [success, setSuccess] = useState<{ ref: string; method: string } | null>(null);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [formErr, setFormErr] = useState('');

  useEffect(() => {
    setPhone(user?.phone || '');
    setAddress(user?.address || '');
  }, [user?.id, user?.phone, user?.address]);

  const items = data?.items || [];
  const total = items.reduce((s: number, i: any) => s + i.unit_price_cents * i.qty, 0);

  const checkout = useMutation({
    mutationFn: () => api('/orders/checkout', { method: 'POST', body: JSON.stringify({ phone, address }) }),
    onSuccess: (d: any) => {
      setOrderId(d.orderId);
      setPayAmount(total);
      setPayOpen(true);
      void refresh();
    },
  });

  const pay = useMutation({
    mutationFn: ({ method, transactionId }: { method: PaymentMethod; transactionId?: string }) =>
      api(`/orders/${orderId}/pay`, {
        method: 'POST',
        body: JSON.stringify({ payment_method: method, transaction_id: transactionId }),
      }),
    onSuccess: (d: any) => {
      setPayOpen(false);
      setSuccess({ ref: d?.payment_ref || '', method: d?.payment_method || '' });
    },
  });

  function placeOrder() {
    setFormErr('');
    if (phone.trim().length < 7) { setFormErr('Enter a valid phone number for delivery.'); return; }
    if (address.trim().length < 5) { setFormErr('Enter the address where this order should be delivered.'); return; }
    checkout.mutate();
  }

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-extrabold text-slate-900 mb-6">Checkout</h1>

      <div className="card p-6 mb-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-slate-900">Delivery details</h2>
          <Link to="/account?tab=profile" className="text-xs text-brand-600 font-semibold hover:underline">Manage in profile</Link>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Phone number</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="+91 98765 43210" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Delivery address</label>
            <textarea value={address} onChange={(e) => setAddress(e.target.value)} className="input min-h-[80px]" placeholder="Flat / house, street, city, state, PIN code" />
          </div>
        </div>
        <p className="text-xs text-slate-400 mt-2">Saved to your profile and attached to this order.</p>
      </div>

      <div className="card p-6">
        <div className="flex justify-between items-center mb-4">
          <span className="text-slate-600">Order total</span>
          <span className="text-2xl font-extrabold text-brand-700">₹{(orderId ? payAmount : total).toLocaleString()}</span>
        </div>
        {!orderId ? (
          <>
            {items.length === 0 && <div className="text-sm text-slate-500 mb-4">Your cart is empty. Add items before checking out.</div>}
            <button onClick={placeOrder} disabled={checkout.isPending || items.length === 0} className="btn btn-primary btn-lg w-full">
              {checkout.isPending ? 'Placing order…' : 'Place order'}
            </button>
          </>
        ) : (
          <>
            <div className="mb-3 text-sm text-slate-600">
              Order <span className="font-semibold text-slate-900">#{orderId}</span> created. Choose a payment method to pay.
            </div>
            <button onClick={() => setPayOpen(true)} className="btn btn-accent btn-lg w-full">Pay ₹{payAmount.toLocaleString()}</button>
          </>
        )}
        {formErr && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mt-3">{formErr}</div>}
        {checkout.isError && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mt-3">{(checkout.error as Error).message}</div>}
        {pay.isError && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mt-3">{(pay.error as Error).message}</div>}
      </div>

      <PaymentDialog
        open={payOpen}
        amount={payAmount}
        pending={pay.isPending}
        onCancel={() => setPayOpen(false)}
        onPay={(method, transactionId) => pay.mutate({ method, transactionId })}
      />

      {success && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-[var(--shadow-elevated)] fade-in-up">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center text-2xl mx-auto">✓</div>
            <h2 className="text-lg font-bold text-center mt-3 text-slate-900">Order placed</h2>
            <p className="text-xs text-slate-500 text-center mt-1">We will deliver to {address || 'your saved address'}.</p>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="font-semibold capitalize">{success.method}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Transaction ID</span><span className="font-mono font-semibold text-slate-900">{success.ref}</span></div>
            </div>
            <button onClick={() => { setSuccess(null); navigate('/orders'); }} className="btn btn-primary btn-md w-full mt-5">View orders</button>
          </div>
        </div>
      )}
    </div>
  );
}
