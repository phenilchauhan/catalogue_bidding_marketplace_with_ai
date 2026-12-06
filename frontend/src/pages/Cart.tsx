import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Link } from 'react-router-dom';

export default function CartPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['cart'], queryFn: () => api('/cart') });
  const remove = useMutation({ mutationFn: (id: number) => api(`/cart/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['cart'] }) });
  const items = data?.items || [];
  const total = items.reduce((s: number, i: any) => s + i.unit_price_cents * i.qty, 0);

  return (
    <div className="max-w-4xl mx-auto">
      <h1 className="text-2xl font-extrabold text-slate-900 mb-6">Your cart</h1>
      {items.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="text-5xl mb-3">🛒</div>
          <div className="font-semibold text-slate-700">Your cart is empty</div>
          <Link to="/" className="btn btn-primary btn-md mt-4 inline-flex">Start shopping</Link>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-3">
            {items.map((i: any) => (
              <div key={i.id} className="card p-4 flex items-center gap-4">
                <img src={i.image_url} alt={i.title} className="w-20 h-20 object-cover rounded-xl" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{i.title}</div>
                  <div className="text-sm text-slate-500">₹{i.unit_price_cents.toLocaleString()} × {i.qty}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-brand-700">₹{(i.unit_price_cents * i.qty).toLocaleString()}</div>
                  <button onClick={() => remove.mutate(i.id)} className="text-xs text-red-500 hover:text-red-700 mt-1">Remove</button>
                </div>
              </div>
            ))}
          </div>
          <div className="card p-5 h-fit sticky top-24">
            <h2 className="font-bold text-slate-900 mb-4">Order summary</h2>
            <div className="flex justify-between text-sm text-slate-600 mb-2">
              <span>Subtotal</span><span>₹{total.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-sm text-slate-600 mb-4">
              <span>Shipping</span><span className="text-emerald-600 font-medium">Free</span>
            </div>
            <div className="border-t border-slate-100 pt-3 flex justify-between font-extrabold text-lg text-slate-900">
              <span>Total</span><span className="text-brand-700">₹{total.toLocaleString()}</span>
            </div>
            <Link to="/checkout" className="btn btn-primary btn-lg w-full mt-5">Checkout</Link>
          </div>
        </div>
      )}
    </div>
  );
}