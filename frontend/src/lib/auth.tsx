import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';

export interface User {
  id: number;
  name: string;
  email: string;
  role: 'buyer' | 'admin';
  phone: string | null;
  address: string | null;
}

export interface ProfileUpdate {
  name?: string;
  phone?: string;
  address?: string;
  current_password?: string;
  new_password?: string;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (e: string, p: string) => Promise<void>;
  signup: (n: string, e: string, p: string, phone: string, address: string, r?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  updateProfile: (payload: ProfileUpdate) => Promise<void>;
}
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
  async function signup(name: string, email: string, password: string, phone: string, address: string, role = 'buyer') {
    const d = await api<{ user: User }>('/auth/signup', { method: 'POST', body: JSON.stringify({ name, email, password, phone, address, role }) });
    setUser(d.user);
  }
  async function updateProfile(payload: ProfileUpdate) {
    const d = await api<{ user: User }>('/auth/profile', { method: 'PUT', body: JSON.stringify(payload) });
    setUser(d.user);
  }
  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  }
  return <Ctx.Provider value={{ user, loading, login, signup, logout, refresh, updateProfile }}>{children}</Ctx.Provider>;
}

export function useAuth() { return useContext(Ctx); }
