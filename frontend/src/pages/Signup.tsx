import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useNavigate } from 'react-router-dom';

export default function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('buyer');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try { await signup(name, email, password, role); navigate('/'); }
    catch (e: any) { setErr(e.message); }
  }
  return (
    <form onSubmit={submit} className="max-w-sm mx-auto space-y-3">
      <h1 className="text-xl font-bold">Sign up</h1>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="border w-full px-3 py-2 rounded" />
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="border w-full px-3 py-2 rounded" />
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 8)" className="border w-full px-3 py-2 rounded" />
      <select value={role} onChange={(e) => setRole(e.target.value)} className="border w-full px-3 py-2 rounded">
        <option value="buyer">Buyer</option>
        <option value="admin">Admin/Seller</option>
      </select>
      {err && <div className="text-red-600 text-sm">{err}</div>}
      <button className="bg-blue-600 text-white w-full py-2 rounded">Sign up</button>
    </form>
  );
}