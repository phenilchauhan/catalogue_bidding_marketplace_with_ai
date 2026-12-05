import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useNavigate } from 'react-router-dom';

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { data } = useQuery({ queryKey: ['cart'], queryFn: () => api('/cart') });
  const [orderId, setOrderId] = useState<number | null>(null);
  const checkout = useMutation({ mutationFn: () => api('/orders/checkout', { method: 'POST' }), onSuccess: (d: any) => setOrderId(d.orderId) });
  const pay = useMutation({ mutationFn: () => api(`/orders/${orderId}/pay`, { method: 'POST' }), onSuccess: () => navigate('/orders') });
  const items = data?.items || [];
  const total = items.reduce((s: number, i: any) => s + i.unit_price_cents * i.qty, 0);
  return (
    <div>
      <h1 className="text-xl font-bold mb-4">Checkout</h1>
      <div className="mb-4">Total: ₹{(total / 100).toLocaleString()}</div>
      {!orderId ? (
        <button onClick={() => checkout.mutate()} disabled={checkout.isPending} className="bg-blue-600 text-white px-4 py-2 rounded">Place order</button>
      ) : (
        <div>
          <div className="mb-2">Order #{orderId} created. Mocked payment:</div>
          <button onClick={() => pay.mutate()} disabled={pay.isPending} className="bg-green-600 text-white px-4 py-2 rounded">Pay Now (mock)</button>
        </div>
      )}
      {checkout.isError && <div className="text-red-600 mt-2">{(checkout.error as Error).message}</div>}
    </div>
  );
}