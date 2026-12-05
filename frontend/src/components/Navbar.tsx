import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export default function Navbar() {
  const { user, logout } = useAuth();
  return (
    <nav className="border-b bg-white">
      <div className="max-w-6xl mx-auto px-4 py-3 flex items-center gap-4">
        <Link to="/" className="font-bold text-lg">CatalogueBid</Link>
        <Link to="/" className="text-sm">Shop</Link>
        {user?.role === 'admin' && <Link to="/admin/products" className="text-sm">Admin</Link>}
        <div className="ml-auto flex items-center gap-3">
          <Link to="/cart" className="text-sm">Cart</Link>
          {user ? (
            <>
              <Link to="/orders" className="text-sm">Orders</Link>
              <Link to="/wins" className="text-sm">My Wins</Link>
              <span className="text-sm text-gray-600">{user.name}</span>
              <button onClick={logout} className="text-sm text-blue-600">Logout</button>
            </>
          ) : (
            <>
              <Link to="/login" className="text-sm text-blue-600">Login</Link>
              <Link to="/signup" className="text-sm text-blue-600">Sign up</Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}