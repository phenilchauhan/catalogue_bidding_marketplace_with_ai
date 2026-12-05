import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Link } from 'react-router-dom';

export default function AdminProducts() {
  const { data } = useQuery({ queryKey: ['admin-products'], queryFn: () => api('/products?limit=100') });
  const products = data?.products || [];
  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-xl font-bold">Products</h1>
        <Link to="/admin/products/new" className="bg-blue-600 text-white px-3 py-2 rounded text-sm">New product</Link>
      </div>
      <div className="space-y-2">
        {products.map((p: any) => (
          <div key={p.id} className="border rounded p-3 flex items-center gap-3">
            <img src={p.image_url} alt={p.title} className="w-12 h-12 object-cover rounded" />
            <div className="flex-1">
              <div className="font-medium">{p.title}</div>
              <div className="text-xs text-gray-500">{p.listing_type} · {p.category_name}</div>
            </div>
            <Link to={`/admin/products/${p.id}/edit`} className="text-blue-600 text-sm">Edit</Link>
          </div>
        ))}
      </div>
    </div>
  );
}