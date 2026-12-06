import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { useState } from 'react';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: cart } = useQuery({
    queryKey: ['cart'],
    queryFn: () => api('/cart'),
    enabled: !!user,
    staleTime: 0,
  });
  const cartCount = (cart?.items || []).reduce((sum: number, i: any) => sum + Number(i.qty || 0), 0);

  function search(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim()) navigate(`/?q=${encodeURIComponent(q.trim())}`);
  }

  return (
    <header className="sticky top-0 z-40 backdrop-blur bg-white/80 border-b border-slate-200/70">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-center gap-4 h-16">
          <Link to="/" className="flex items-center gap-2 shrink-0">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-600 to-brand-800 text-white grid place-items-center font-extrabold shadow-sm">C</span>
            <span className="font-extrabold text-lg tracking-tight hidden sm:block">Catalogue<span className="text-brand-600">Bid</span></span>
          </Link>

          <form onSubmit={search} className="hidden md:flex flex-1 max-w-xl">
            <div className="relative w-full">
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search products, brands, categories…"
                className="w-full rounded-full border border-slate-200 bg-slate-50 pl-11 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white transition"
              />
              <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </div>
          </form>

          <nav className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link to="/cart" aria-label={`Cart${cartCount > 0 ? ` (${cartCount} item${cartCount === 1 ? '' : 's'})` : ''}`} className="relative p-2 rounded-xl hover:bg-slate-100 transition">
              <svg className="w-6 h-6 text-slate-700" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13l-1.4 6h12.8M7 13 5.4 5M10 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm7 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/></svg>
              {cartCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent-600 text-white text-[11px] font-bold grid place-items-center leading-none">
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              )}
            </Link>

            {user ? (
              <div className="relative">
                <button onClick={() => setMenuOpen((v) => !v)} className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full hover:bg-slate-100 transition">
                  <span className="w-8 h-8 rounded-full bg-gradient-to-br from-brand-500 to-accent-600 text-white grid place-items-center font-bold text-sm">{user.name[0]?.toUpperCase()}</span>
                  <span className="hidden sm:block text-sm font-medium text-slate-700">{user.name.split(' ')[0]}</span>
                </button>
                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-56 card p-2 shadow-[var(--shadow-elevated)] fade-in-up">
                    <div className="px-3 py-2 border-b border-slate-100">
                      <div className="font-semibold text-sm">{user.name}</div>
                      <div className="text-xs text-slate-500 truncate">{user.email}</div>
                    </div>
                    <Link to="/account" onClick={() => setMenuOpen(false)} className="block px-3 py-2 text-sm rounded-lg hover:bg-slate-50">My Account</Link>
                    <Link to="/wins" onClick={() => setMenuOpen(false)} className="block px-3 py-2 text-sm rounded-lg hover:bg-slate-50">My Wins</Link>
                    <Link to="/orders" onClick={() => setMenuOpen(false)} className="block px-3 py-2 text-sm rounded-lg hover:bg-slate-50">My Orders</Link>
                    {user.role === 'admin' && (
                      <>
                        <Link to="/admin/products" onClick={() => setMenuOpen(false)} className="block px-3 py-2 text-sm rounded-lg hover:bg-slate-50">Admin Panel</Link>
                       
                      </>
                    )}
                    <button onClick={() => { logout(); setMenuOpen(false); }} className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-red-50 text-red-600">Logout</button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link to="/login" className="btn btn-ghost btn-sm">Log in</Link>
                <Link to="/signup" className="btn btn-primary btn-sm hidden sm:inline-flex">Sign up</Link>
              </div>
            )}
          </nav>
        </div>
      </div>
    </header>
  );
}