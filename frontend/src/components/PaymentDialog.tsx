import { useEffect, useState } from 'react';

export type PaymentMethod = 'cash' | 'card' | 'upi';

export default function PaymentDialog({
  open,
  amount,
  pending,
  onCancel,
  onPay,
}: {
  open: boolean;
  amount?: number;
  pending?: boolean;
  onCancel: () => void;
  onPay: (method: PaymentMethod, transactionId?: string) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [txn, setTxn] = useState('');

  useEffect(() => {
    if (open) {
      setMethod('cash');
      setTxn('');
    }
  }, [open]);

  if (!open) return null;

  const needsTxn = method === 'upi';
  const txnOk = !needsTxn || (txn.trim().length >= 4 && txn.trim().length <= 64);

  return (
    <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-[var(--shadow-elevated)] fade-in-up">
        <h2 className="text-lg font-bold text-slate-900">Payment</h2>
        {amount != null && (
          <div className="mt-1 text-sm text-slate-500">
            Amount due <span className="font-extrabold text-brand-700">₹{amount.toLocaleString()}</span>
          </div>
        )}

        <label htmlFor="pay-method" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mt-5 mb-1">
          Payment method
        </label>
        <select
          id="pay-method"
          value={method}
          onChange={(e) => setMethod(e.target.value as PaymentMethod)}
          className="input"
        >
          <option value="cash">💵 Cash</option>
          <option value="card">💳 Card</option>
          <option value="upi">📱 UPI</option>
        </select>

        {needsTxn && (
          <div className="mt-3 fade-in-up">
            <label htmlFor="pay-txn" className="block text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">
              UPI transaction ID
            </label>
            <input
              id="pay-txn"
              value={txn}
              onChange={(e) => setTxn(e.target.value)}
              placeholder="e.g. 437812345678 or 4378...@ybl"
              className="input"
              autoFocus
            />
            <div className="text-xs text-slate-400 mt-1">Required — it will be saved as the order's transaction ID.</div>
          </div>
        )}

        <div className="flex gap-2 mt-5">
          <button type="button" onClick={onCancel} className="btn btn-ghost btn-md flex-1">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onPay(method, needsTxn ? txn.trim() : undefined)}
            disabled={!!pending || !txnOk}
            className="btn btn-accent btn-md flex-1"
          >
            {pending ? 'Processing…' : 'Pay now'}
          </button>
        </div>
      </div>
    </div>
  );
}
