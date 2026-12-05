import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';

interface User { id: number; name: string; email: string; role: 'buyer' | 'admin'; }
interface AuthCtx { user: User | null; loading: boolean; login: (e: string, p: string) => Promise<void>; signup: (n: string, e: string, p: string, r?: string) => Promise<void>; logout: () => Promise<void>; refresh: () => Promise<void>; }
const Ctx = createContext<AuthCtx>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  async function refresh() {
    try { const d = await api<{ user: User }>('/auth/me'); setUser(d.user); }
    catch { setUser(null); }
    finally { setLoading(false); }
  }
  useEffect(() => { refresh(); }, []);
  async function login(email: string, password: string) {
    const d = await api<{ user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    setUser(d.user);
  }
  async function signup(name: string, email: string, password: string, role = 'buyer') {
    const d = await api<{ user: User }>('/auth/signup', { method: 'POST', body: JSON.stringify({ name, email, password, role }) });
    setUser(d.user);
  }
  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  }
  return <Ctx.Provider value={{ user, loading, login, signup, logout, refresh }}>{children}</Ctx.Provider>;
}

export function useAuth() { return useContext(Ctx); }