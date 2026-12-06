import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useEffect, useState, useRef } from 'react';
import { api } from '../lib/api';
import { io } from 'socket.io-client';
import { useAuth } from '../lib/auth';
import { showToast } from '../lib/toast';
import PaymentDialog, { type PaymentMethod } from '../components/PaymentDialog';

export default function ProductPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [bid, setBid] = useState('');
  const [msg, setMsg] = useState('');
  const [addingToCart, setAddingToCart] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [payOpen, setPayOpen] = useState(false);
  const [paidInfo, setPaidInfo] = useState<{ ref: string; method: string } | null>(null);
  const socketRef = useRef<any>(null);

  const { data, isLoading } = useQuery({ queryKey: ['product', id], queryFn: () => api(`/products/${id}`) });
  const { data: similar } = useQuery({ queryKey: ['similar', id], queryFn: () => api(`/ai/similar/${id}`) });
  const { data: winsData } = useQuery({ queryKey: ['wins'], queryFn: () => api('/orders/wins'), enabled: !!user });
  const [guidance, setGuidance] = useState<any>(null);
  const [qa, setQa] = useState('');
  const [qaAns, setQaAns] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [suggestedBid, setSuggestedBid] = useState<number | null>(null);
  const lastQuestionRef = useRef('');
  const bidInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const s = io({ path: '/socket.io' });
    socketRef.current = s;
    s.emit('join', Number(id));
    s.on('bid', () => {
      qc.invalidateQueries({ queryKey: ['product', id] });
      // Keep a visible AI answer in sync with the new live bid (Socket.IO).
      if (lastQuestionRef.current) void askQa(lastQuestionRef.current);
    });
    s.on('auction_closed', () => qc.invalidateQueries({ queryKey: ['product', id] }));
    return () => { s.emit('leave', Number(id)); s.disconnect(); };
  }, [id, qc]);

  const placeBid = useMutation({
    mutationFn: (amount: number) => api(`/bids/${id}`, { method: 'POST', body: JSON.stringify({ amount_cents: amount }) }),
    onSuccess: (d: any) => {
      setMsg(d.extended ? 'Bid placed — auction extended by 2 min!' : 'Bid placed successfully!');
      setBid('');
      qc.invalidateQueries({ queryKey: ['product', id] });
    },
    onError: (e: any) => setMsg(e.message),
  });

  // A time-up auction whose top bidder is the signed-in customer can be claimed
  // and paid right here, without waiting for the admin to close the listing.
  const payWin = useMutation({
    mutationFn: async ({ method, transactionId }: { method: PaymentMethod; transactionId?: string }) => {
      const d: any = await api(`/orders/pay-win/${id}`, { method: 'POST', body: JSON.stringify({}) });
      const r: any = await api(`/orders/${d.orderId}/pay`, { method: 'POST', body: JSON.stringify({ payment_method: method, transaction_id: transactionId }) });
      return r;
    },
    onSuccess: (d: any) => {
      setPayOpen(false);
      setPaidInfo({ ref: d?.payment_ref || '', method: d?.payment_method || '' });
      qc.invalidateQueries({ queryKey: ['product', id] });
      qc.invalidateQueries({ queryKey: ['wins'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (e: any) => showToast(e?.message || 'Payment failed', 'error'),
  });

  if (isLoading) return <div className="card p-12 text-center text-slate-500">Loading product…</div>;
  const p = data?.product;
  if (!p) return <div className="card p-12 text-center text-slate-500">Product not found.</div>;

  const isAuction = p.listing_type === 'auction';
  const currentBid = p.current_bid_cents ?? p.starting_price_cents;
  const minInc = p.min_increment_cents || 0;
  const minBid = currentBid + minInc;
  const bidWindowMin = p.starts_at && p.original_ends_at
    ? Math.round((new Date(p.original_ends_at).getTime() - new Date(p.starts_at).getTime()) / 60000)
    : null;
  const endsAt = p.ends_at ? new Date(p.ends_at).getTime() : null;
  // Only the admin's status closes an auction; a passed end time does not.
  const closed = p.status !== 'active';
  const closedLabel = p.status === 'sold' ? 'Sold' : p.status === 'ended' ? 'Ended' : p.status === 'cancelled' ? 'Cancelled' : 'Closed';
  const timeUp = endsAt !== null && now >= endsAt;
  const remaining = endsAt ? Math.max(0, endsAt - now) : 0;
  const totalSec = Math.floor(remaining / 1000);
  const days = Math.floor(totalSec / 86400);
  const hh = Math.floor((totalSec % 86400) / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  const timeLeft = days > 0
    ? `${days}d ${hh}h ${mm}m`
    : hh > 0
      ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
      : `${mm}:${String(ss).padStart(2, '0')}`;
  const reserve = p.reserve_price_cents ?? null;
  const reserveMet = reserve == null || currentBid >= reserve;
  const isTopBidder = !!user && p.current_bidder_id === user.id;
  // Time is up but the admin has not closed it: the top bidder already owns the win.
  const timeUpWin = isAuction && !closed && timeUp && isTopBidder && reserveMet && currentBid > 0;
  const wonClosed = closed && (p.status === 'sold' || p.status === 'ended') && !!user && p.winner_id === user.id;
  const myWin = ((winsData?.wins as any[]) || []).find((w: any) => Number(w.id) === Number(p.id) && w.user_id === user?.id);
  const winPaid = !!myWin?.paid;
  const showWinBanner = !!(user && (timeUpWin || wonClosed) && !winPaid);
  const missingContact = !user?.phone || !user?.address;

  async function loadGuidance() {
    const g = await api('/ai/price-guidance', { method: 'POST', body: JSON.stringify({ productId: Number(id) }) });
    setGuidance(g);
  }
  async function askQa(question?: string) {
    const text = (question ?? qa).trim();
    if (!text) return;
    lastQuestionRef.current = text;
    setQaLoading(true);
    try {
      const r = await api('/ai/qa', { method: 'POST', body: JSON.stringify({ productId: Number(id), question: text }) });
      setQaAns(r.answer);
      setSuggestedBid(typeof r.suggestedBid === 'number' ? r.suggestedBid : null);
    } catch (e: any) {
      setQaAns(`Could not get an answer right now: ${e.message}`);
    } finally {
      setQaLoading(false);
    }
  }

  function useSuggestedBid(amount: number) {
    setBid(String(amount));
    setTimeout(() => {
      bidInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      bidInputRef.current?.focus();
    }, 50);
  }
  async function addToCart() {
    if (addingToCart) return;
    setAddingToCart(true);
    try {
      await api('/cart', { method: 'POST', body: JSON.stringify({ product_id: p.id, qty: 1 }) });
      // Refresh the cart so the navbar badge and the cart page both show the new item.
      await qc.invalidateQueries({ queryKey: ['cart'] });
      showToast('Added successfully into cart');
      setMsg('Added successfully into cart');
    } catch (e: any) {
      showToast(e?.message || 'Could not add to cart', 'error');
      setMsg(e?.message || 'Could not add to cart');
    } finally {
      setAddingToCart(false);
    }
  }

  return (
    <div className="grid lg:grid-cols-5 gap-6 sm:gap-8">
      <PaymentDialog
        open={payOpen}
        amount={Number(currentBid)}
        pending={payWin.isPending}
        onCancel={() => setPayOpen(false)}
        onPay={(method, transactionId) => payWin.mutate({ method, transactionId })}
      />

      {paidInfo && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-[var(--shadow-elevated)] fade-in-up">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center text-2xl mx-auto">✓</div>
            <h2 className="text-lg font-bold text-center mt-3 text-slate-900">Order placed</h2>
            <p className="text-xs text-slate-500 text-center mt-1">We will deliver to the address saved in your account.</p>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="font-semibold capitalize">{paidInfo.method}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Transaction ID</span><span className="font-mono font-semibold text-slate-900">{paidInfo.ref}</span></div>
            </div>
            <button onClick={() => setPaidInfo(null)} className="btn btn-primary btn-md w-full mt-5">Close</button>
          </div>
        </div>
      )}
      {/* Left: image + auction panel */}
      <div className="lg:col-span-3 space-y-5">
        <div className="card overflow-hidden">
          <img src={p.image_url} alt={p.title} className="w-full aspect-[4/3] object-cover" />
        </div>

        {isAuction && (
          <div className="card p-5 sm:p-6 bg-gradient-to-br from-slate-900 to-slate-800 text-white">
            <div className="flex items-center justify-between mb-4">
              <span className="badge bg-accent-600 text-white">LIVE AUCTION</span>
              {closed ? <span className="badge bg-slate-600 text-white">{closedLabel.toUpperCase()}</span> : <span className="badge bg-emerald-500 text-white animate-pulse">● LIVE</span>}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-xs text-slate-400 uppercase tracking-wide">Current bid</div>
                <div className="text-3xl sm:text-4xl font-extrabold mt-1">₹{currentBid.toLocaleString()}</div>
                <div className="text-xs text-slate-400 mt-1">Min increment ₹{minInc.toLocaleString()}</div>
                {bidWindowMin != null && bidWindowMin > 0 && bidWindowMin <= 20 && (
                  <div className="text-xs text-emerald-300 mt-1">Bid window: {bidWindowMin} min</div>
                )}
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400 uppercase tracking-wide">{closed ? 'Status' : 'Time left'}</div>
                {endsAt && !closed ? (
                  <div className="text-3xl sm:text-4xl font-mono font-extrabold mt-1 text-amber-400">{timeLeft}</div>
                ) : (
                  <div className="text-2xl font-bold mt-1 text-red-400">{closedLabel}</div>
                )}
                {p.ends_at && <div className="text-xs text-slate-400 mt-1">Ends {new Date(p.ends_at).toLocaleString()}</div>}
                {!closed && timeUp && (
                  <div className="text-xs text-amber-300 mt-1">Time up — bidding has closed for this auction</div>
                )}
              </div>
            </div>

            {showWinBanner && (
              <div className="mt-4 p-4 rounded-xl bg-emerald-500/20 border border-emerald-400/40">
                <div className="text-emerald-200 font-bold">🎉 You have won this auction!</div>
                <div className="text-xs text-emerald-300 mt-1">
                  Winning bid ₹{Number(currentBid).toLocaleString()} ·{' '}
                  {timeUpWin ? 'Auction time is up — pay now to place your order.' : 'Auction closed — pay now to place your order.'}
                </div>
                <div className="mt-3 flex gap-2 flex-wrap">
                  {missingContact ? (
                    <a href="/account?tab=profile" className="btn btn-accent btn-sm">Add delivery details</a>
                  ) : (
                    <button onClick={() => setPayOpen(true)} disabled={payWin.isPending} className="btn btn-accent btn-sm">Pay now</button>
                  )}
                  <a href="/wins" className="btn btn-ghost btn-sm">View in My Wins</a>
                </div>
              </div>
            )}

            {!closed && timeUp && isTopBidder && !reserveMet && (
              <div className="mt-4 p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-sm">
                You are the highest bidder, but the reserve price of ₹{Number(reserve).toLocaleString()} is not met yet — keep bidding to win this auction.
              </div>
            )}

            {wonClosed && winPaid && (
              <div className="mt-4 p-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-sm">
                🎉 You won this auction · order #{myWin?.orderId} placed.{' '}
                <a href="/orders" className="underline text-white">View order →</a>
              </div>
            )}

            {!closed && timeUp && (
              <div className="mt-5 rounded-xl border border-slate-600 bg-slate-700/40 px-4 py-3 text-sm text-slate-300">
                Bidding closed when the timer reached zero. No further bids are accepted.
              </div>
            )}
            {!closed && !timeUp && user && (
              <div className="mt-5 flex gap-2">
                <input
                  ref={bidInputRef}
                  type="number"
                  value={bid}
                  onChange={(e) => setBid(e.target.value)}
                  placeholder={`Min bid ₹${minBid.toLocaleString()}`}
                  className="flex-1 rounded-xl border border-slate-600 bg-slate-700/60 px-4 py-2.5 text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
                <button onClick={() => { if (!timeUp && Number(bid) > 0) placeBid.mutate(Number(bid)); }} disabled={placeBid.isPending || timeUp} className="btn btn-accent btn-md whitespace-nowrap">
                  {placeBid.isPending ? 'Placing…' : 'Place bid'}
                </button>
              </div>
            )}
            {!user && !closed && !timeUp && (
              <div className="mt-4 text-sm text-slate-300">Please <a href="/login" className="text-amber-400 underline">log in</a> to bid.</div>
            )}
            {msg && <div className="mt-3 text-sm text-amber-300">{msg}</div>}
          </div>
        )}

        {!isAuction && (
          <div className="card p-5 sm:p-6">
            <div className="text-xs text-slate-500 uppercase tracking-wide">Price</div>
            <div className="text-3xl sm:text-4xl font-extrabold text-brand-700 mt-1">₹{p.price_cents.toLocaleString()}</div>
            {user && (
              <button onClick={addToCart} disabled={addingToCart} className="btn btn-primary btn-lg mt-4 w-full sm:w-auto">
                {addingToCart ? 'Adding…' : 'Add to cart'}
              </button>
            )}
          </div>
        )}

        {isAuction && p.price_cents && (
          <div className="card p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">Buy Now price</div>
              <div className="text-xl font-bold text-emerald-600">₹{p.price_cents.toLocaleString()}</div>
            </div>
            <button onClick={addToCart} disabled={addingToCart} className="btn btn-ghost btn-md">
              {addingToCart ? 'Adding…' : 'Buy Now'}
            </button>
          </div>
        )}
      </div>

      {/* Right: details */}
      <div className="lg:col-span-2 space-y-5">
        <div>
          <div className="text-xs font-semibold text-brand-600 uppercase tracking-wide">{p.category_name}</div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1 leading-tight">{p.title}</h1>
          <p className="mt-3 text-slate-600 leading-relaxed">{p.description}</p>
          {p.specs && (
            <pre className="mt-3 text-xs bg-slate-50 border border-slate-200 p-3 rounded-xl overflow-auto">{JSON.stringify(p.specs, null, 2)}</pre>
          )}
        </div>

        <div className="card p-4">
          <div className="flex gap-2 flex-wrap">
            <button onClick={loadGuidance} className="btn btn-ghost btn-sm">✦ Price guidance</button>
          </div>
          {guidance && (
            <div className="mt-3 p-3 rounded-xl bg-brand-50 border border-brand-100">
              <div className="font-bold text-brand-800">Verdict: {guidance.verdict}</div>
              <div className="text-sm text-slate-700 mt-1">{guidance.reasoning}</div>
            </div>
          )}
        </div>

        <div className="card p-4">
          <h2 className="font-bold text-slate-900 mb-2">Bid history</h2>
          <ul className="text-sm divide-y divide-slate-100">
            {data?.bids?.map((b: any) => (
              <li key={b.id} className="flex items-center justify-between py-2">
                <span className="font-medium text-slate-700">{b.bidder}</span>
                <span className="font-bold text-brand-700">₹{b.amount_cents.toLocaleString()}</span>
                <span className="text-xs text-slate-400">{new Date(b.created_at).toLocaleTimeString()}</span>
              </li>
            ))}
            {(!data?.bids || data.bids.length === 0) && <li className="py-2 text-slate-400 text-sm">No bids yet — be the first!</li>}
          </ul>
        </div>

        <div className="card p-4">
          <h2 className="font-bold text-slate-900 mb-1">Ask a question</h2>
          <p className="text-xs text-slate-500 mb-2">Ask about specs or what to bid — answers use live auction data.</p>
          <div className="flex gap-2">
            <input
              value={qa}
              onChange={(e) => setQa(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void askQa(); }}
              placeholder="What bid should I place?"
              className="input"
            />
            <button onClick={() => askQa()} disabled={qaLoading || !qa.trim()} className="btn btn-ghost btn-sm whitespace-nowrap">
              {qaLoading ? 'Asking…' : 'Ask'}
            </button>
          </div>
          {qaAns && <div className="mt-3 text-sm bg-slate-50 border border-slate-200 p-3 rounded-xl whitespace-pre-line">{qaAns}</div>}
          {suggestedBid != null && (
            <div className="mt-2 flex items-center gap-2 flex-wrap text-sm">
              <span className="text-slate-600">Suggested next bid: <strong className="text-brand-700">₹{suggestedBid.toLocaleString()}</strong></span>
              {user && !closed && (
                <button onClick={() => useSuggestedBid(suggestedBid)} className="btn btn-ghost btn-sm">Use this bid</button>
              )}
            </div>
          )}
        </div>

        {similar?.products?.length > 0 && (
          <div className="card p-4">
            <h2 className="font-bold text-slate-900 mb-3">Similar items</h2>
            <div className="grid grid-cols-2 gap-2">
              {similar.products.map((s: any) => (
                <a key={s.id} href={`/products/${s.id}`} className="border border-slate-200 rounded-xl p-2 hover:border-brand-300 hover:shadow-sm transition">
                  <div className="font-medium text-xs text-slate-800 line-clamp-2">{s.title}</div>
                  <div className="text-xs font-bold text-brand-700 mt-1">₹{(s.current_bid_cents ?? s.price_cents ?? s.starting_price_cents).toLocaleString()}</div>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}