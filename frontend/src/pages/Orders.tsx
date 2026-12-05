import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

export default function OrdersPage() {
  const { data } = useQuery({ queryKey: ['orders'], queryFn: () => api('/orders') });
  const orders = data?.orders || [];
  return (
    <div>
      <h1 className="text-xl font-bold mb-4">Order History</h1>
      {orders.length === 0 && <div>No orders</div>}
      {orders.map((o: any) => (
        <div key={o.id} className="border rounded p-3 mb-3">
          <div className="flex justify-between">
            <span>Order #{o.id}</span>
            <span className="text-sm">{o.status}</span>
          </div>
          <div className="text-sm text-gray-500">{new Date(o.created_at).toLocaleString()}</div>
          <div className="font-semibold">₹{(o.total_cents / 100).toLocaleString()}</div>
          <ul className="text-sm mt-1">
            {o.items?.map((it: any) => <li key={it.id}>{it.title_snapshot} × {it.qty}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}