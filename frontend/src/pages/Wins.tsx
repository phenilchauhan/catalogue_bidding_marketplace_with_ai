import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useNavigate } from 'react-router-dom';

export default function WinsPage() {
  const navigate = useNavigate();
  const { data } = useQuery({ queryKey: ['wins'], queryFn: () => api('/orders/wins') });
  const wins = data?.wins || [];
  const pay = useMutation({
    mutationFn: (productId: number) => api(`/orders/pay-win/${productId}`, { method: 'POST' }),
    onSuccess: (d: any) => { navigate(`/checkout?order=${d.orderId}`); },
  });
  return (
    <div>
      <h1 className="text-xl font-bold mb-4">My Wins</h1>
      {wins.length === 0 && <div>No wins yet</div>}
      {wins.map((w: any) => (
        <div key={w.id} className="border rounded p-3 mb-3 flex items-center gap-3">
          <img src={w.image_url} alt={w.title} className="w-16 h-16 object-cover rounded" />
          <div className="flex-1">
            <div className="font-medium">{w.title}</div>
            <div>Winning bid: ₹{(w.current_bid_cents / 100).toLocaleString()}</div>
          </div>
          <button onClick={() => pay.mutate(w.id)} className="bg-green-600 text-white px-3 py-1 rounded">Pay Now</button>
        </div>
      ))}
    </div>
  );
}