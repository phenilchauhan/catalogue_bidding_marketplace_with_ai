import { useEffect, useState } from 'react';

type Tone = 'success' | 'error';
type ToastItem = { id: number; message: string; tone: Tone };

let listeners: ((t: ToastItem) => void)[] = [];
let nextId = 1;

export function showToast(message: string, tone: Tone = 'success') {
  const item: ToastItem = { id: nextId++, message, tone };
  listeners.forEach((l) => l(item));
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const add = (t: ToastItem) => {
      setItems((cur) => [...cur, t]);
      setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== t.id)), 3000);
    };
    listeners.push(add);
    return () => {
      listeners = listeners.filter((l) => l !== add);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="fixed top-20 right-4 z-50 space-y-2 pointer-events-none">
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`fade-in-up flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-[var(--shadow-elevated)] text-white ${
            t.tone === 'error' ? 'bg-red-600' : 'bg-emerald-600'
          }`}
        >
          <span aria-hidden="true">{t.tone === 'error' ? '!' : '✓'}</span>
          <span className="text-sm font-medium">{t.message}</span>
        </div>
      ))}
    </div>
  );
}
