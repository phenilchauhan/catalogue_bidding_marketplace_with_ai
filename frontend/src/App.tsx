import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './lib/auth';
import Home from './pages/Home';
import ProductPage from './pages/Product';
import CartPage from './pages/Cart';
import CheckoutPage from './pages/Checkout';
import OrdersPage from './pages/Orders';
import WinsPage from './pages/Wins';
import AccountPage from './pages/Account';
import LoginPage from './pages/Login';
import SignupPage from './pages/Signup';
import AdminProducts from './pages/AdminProducts';
import AdminProductForm from './pages/AdminProductForm';
import Navbar from './components/Navbar';
import { Toaster } from './lib/toast';

const qc = new QueryClient();

function Protected({ children, role }: { children: React.ReactNode; role?: string }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8">Loading...</div>;
  if (!user) return <Navigate to="/login" />;
  if (role && user.role !== role) return <Navigate to="/" />;
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <BrowserRouter>
          <Navbar />
          <Toaster />
          <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/products/:id" element={<ProductPage />} />
              <Route path="/cart" element={<CartPage />} />
              <Route path="/checkout" element={<Protected><CheckoutPage /></Protected>} />
              <Route path="/orders" element={<Protected><OrdersPage /></Protected>} />
              <Route path="/wins" element={<Protected><WinsPage /></Protected>} />
              <Route path="/account" element={<Protected><AccountPage /></Protected>} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/admin/products" element={<Protected role="admin"><AdminProducts /></Protected>} />
              <Route path="/admin/products/new" element={<Protected role="admin"><AdminProductForm /></Protected>} />
              <Route path="/admin/products/:id/edit" element={<Protected role="admin"><AdminProductForm /></Protected>} />
            </Routes>
          </main>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}