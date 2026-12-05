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
    <div>
      <h1 className="text-xl font-bold mb-4">Cart</h1>
      {items.length === 0 && <div>Empty</div>}
      {items.map((i: any) => (
        <div key={i.id} className="flex items-center gap-4 border-b py-3">
          <img src={i.image_url} alt={i.title} className="w-16 h-16 object-cover rounded" />
          <div className="flex-1">
            <div className="font-medium">{i.title}</div>
            <div className="text-sm">₹{(i.unit_price_cents / 100).toLocaleString()} × {i.qty}</div>
          </div>
          <button onClick={() => remove.mutate(i.id)} className="text-red-600 text-sm">Remove</button>
        </div>
      ))}
      {items.length > 0 && (
        <div className="mt-4">
          <div className="font-bold">Total: ₹{(total / 100).toLocaleString()}</div>
          <Link to="/checkout" className="mt-2 inline-block bg-blue-600 text-white px-4 py-2 rounded">Checkout</Link>
        </div>
      )}
    </div>
  );
}