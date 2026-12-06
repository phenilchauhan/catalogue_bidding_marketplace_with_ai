import { useAuth } from '../lib/auth';
import WinsList from '../components/WinsList';

export default function WinsPage() {
  const { user } = useAuth();
  return (
    <div className="max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-extrabold text-slate-900">{user?.role === 'admin' ? 'All wins' : 'My wins'}</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          {user?.role === 'admin'
            ? 'Every auction win, including past winners and paid orders.'
            : 'Every auction you have won is kept here — including past wins.'}
        </p>
      </div>
      <WinsList />
    </div>
  );
}
