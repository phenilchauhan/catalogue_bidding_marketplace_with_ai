import { useAuth } from '../lib/auth';
import OrdersList from '../components/OrdersList';

export default function OrdersPage() {
  const { user } = useAuth();
  return (
    <div className="max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold text-slate-900">{user?.role === 'admin' ? 'All orders' : 'My orders'}</h1>
        <p className="text-sm text-slate-500 mt-0.5">Every order with its payment and delivery details.</p>
      </div>
      <OrdersList />
    </div>
  );
}
