import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useNavigate } from 'react-router-dom';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try { await login(email, password); navigate('/'); }
    catch (e: any) { setErr(e.message); }
  }
  return (
    <form onSubmit={submit} className="max-w-sm mx-auto space-y-3">
      <h1 className="text-xl font-bold">Login</h1>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="border w-full px-3 py-2 rounded" />
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="border w-full px-3 py-2 rounded" />
      {err && <div className="text-red-600 text-sm">{err}</div>}
      <button className="bg-blue-600 text-white w-full py-2 rounded">Login</button>
      <div className="text-sm">Demo: admin@example.com / buyer1@example.com / buyer2@example.com, password password123</div>
    </form>
  );
}