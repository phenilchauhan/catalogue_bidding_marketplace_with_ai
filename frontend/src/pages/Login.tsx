import { useState } from 'react';
import { useAuth } from '../lib/auth';
import PasswordInput from '../components/PasswordInput';
import { useNavigate, Link } from 'react-router-dom';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setLoading(true);
    try { await login(email, password); navigate('/'); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-[70vh] grid place-items-center">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 text-white grid place-items-center font-extrabold text-xl shadow-lg">C</div>
          <h1 className="mt-4 text-2xl font-extrabold text-slate-900">Welcome back</h1>
          <p className="text-slate-500 text-sm mt-1">Log in to bid, buy and track your wins.</p>
        </div>
        <form onSubmit={submit} className="card p-6 sm:p-8 space-y-4 shadow-[var(--shadow-elevated)]">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" placeholder="you@example.com" required />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
            <PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} className="input" placeholder="••••••••" autoComplete="current-password" required />
          </div>
          {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{err}</div>}
          <button disabled={loading} className="btn btn-primary btn-lg w-full">{loading ? 'Signing in…' : 'Sign in'}</button>
          <p className="text-center text-sm text-slate-500">No account? <Link to="/signup" className="text-brand-600 font-semibold hover:underline">Create one</Link></p>
          <div className="text-xs text-slate-400 text-center pt-2 border-t border-slate-100">
            Demo: admin@example.com / buyer1@example.com / buyer2@example.com · password123
          </div>
        </form>
      </div>
    </div>
  );
}