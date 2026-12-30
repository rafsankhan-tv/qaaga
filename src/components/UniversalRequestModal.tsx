'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, ChevronLeft, Loader2, MapPin, Plus, RefreshCw, Send, X } from 'lucide-react';
import { GuestProfile } from '@/data/listings';
import { getAccessToken, getSupabase } from '@/lib/supabaseClient';

type Provider = { email: string; name: string; area: string; listings: string[] };
type Offer = { id: string; provider_email: string; amount: number; currency: string; note: string; status: string; created_at: string };
type RequestItem = {
  id: string; customer_name: string; customer_email: string; service_type: string; title: string;
  location: string; details: Record<string, any>; budget_min: number | null; budget_max: number | null;
  currency: string; status: string; recipient_count?: number; recipient_status?: string;
  my_offer?: Offer | null; offers?: Offer[]; created_at: string;
};

const TYPES = [
  { value: 'stay', label: 'Apartment / Room' },
  { value: 'services', label: 'Home & Personal Services' },
  { value: 'experiences', label: 'Experiences' },
];

export const UniversalRequestModal: React.FC<{ profile: GuestProfile; onClose: () => void }> = ({ profile, onClose }) => {
  const [view, setView] = useState<'create' | 'providers' | 'offers' | 'inbox'>(profile.role === 'host' ? 'inbox' : 'create');
  const [serviceType, setServiceType] = useState('stay');
  const [location, setLocation] = useState('');
  const [title, setTitle] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [nights, setNights] = useState('2');
  const [roomType, setRoomType] = useState('Entire apartment');
  const [guests, setGuests] = useState('2');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [description, setDescription] = useState('');
  const [providers, setProviders] = useState<Provider[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [offerAmounts, setOfferAmounts] = useState<Record<string, string>>({});
  const [offerNotes, setOfferNotes] = useState<Record<string, string>>({});

  const requestFetch = useCallback(async (url: string, init?: RequestInit) => {
    const token = await getAccessToken();
    if (!token) throw new Error('Continue করতে আগে Login করতে হবে।');
    const response = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
      cache: 'no-store',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Request failed. Please try again.');
    return payload;
  }, []);

  const loadRequests = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const payload = await requestFetch(`/api/requests?mode=${profile.role === 'host' ? 'inbox' : 'mine'}`);
      setRequests(payload.requests || []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load requests.'); }
    finally { setLoading(false); }
  }, [profile.role, requestFetch]);

  useEffect(() => {
    if (view !== 'inbox' && view !== 'offers') return;
    void loadRequests();
    const supabase = getSupabase();
    if (!supabase || !profile.email) return;
    const channel = supabase.channel(`qaaga-requests-${profile.email.toLowerCase()}`);
    if (profile.role === 'host') {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'request_recipients', filter: `provider_email=eq.${profile.email.toLowerCase()}` }, () => { void loadRequests(); });
    } else {
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'customer_requests', filter: `customer_email=eq.${profile.email.toLowerCase()}` }, () => { void loadRequests(); });
      channel.on('postgres_changes', { event: '*', schema: 'public', table: 'request_offers', filter: `customer_email=eq.${profile.email.toLowerCase()}` }, () => { void loadRequests(); });
    }
    channel.subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [view, loadRequests, profile.email, profile.role]);

  const findProviders = async () => {
    if (location.trim().length < 2) { setError('একটি নির্দিষ্ট Area / Location লিখো।'); return; }
    setLoading(true); setError(''); setSuccess('');
    try {
      const payload = await requestFetch(`/api/requests?mode=providers&location=${encodeURIComponent(location.trim())}&serviceType=${serviceType}`);
      setProviders(payload.providers || []);
      setSelected((payload.providers || []).map((p: Provider) => p.email));
      setView('providers');
      if (!(payload.providers || []).length) setError('এই লোকেশনে এই ক্যাটাগরির কোনো Active Provider পাওয়া যায়নি।');
    } catch (e) { setError(e instanceof Error ? e.message : 'Provider খুঁজে পাওয়া যায়নি।'); }
    finally { setLoading(false); }
  };

  const sendRequest = async () => {
    if (!selected.length) { setError('কমপক্ষে একজন Provider নির্বাচন করো।'); return; }
    setSending(true); setError('');
    try {
      const payload = await requestFetch('/api/requests', { method: 'POST', body: JSON.stringify({
        serviceType, title: title.trim() || (serviceType === 'stay' ? 'Apartment / Room Request' : 'Service Request'),
        location: location.trim(), customerName: profile.fullName, recipients: selected,
        budgetMin, budgetMax, currency: 'BDT',
        details: serviceType === 'stay'
          ? { checkIn, nights: Number(nights), roomType, guests: Number(guests), description }
          : { preferredDate: checkIn, description, requirements: description },
      }) });
      setSuccess(`তোমার Request সফলভাবে ${payload.recipientCount} জন Provider-কে পাঠানো হয়েছে।`);
      setView('offers');
      await loadRequests();
    } catch (e) { setError(e instanceof Error ? e.message : 'Request পাঠানো যায়নি।'); }
    finally { setSending(false); }
  };

  const sendOffer = async (request: RequestItem) => {
    setSending(true); setError('');
    try {
      await requestFetch('/api/requests', { method: 'POST', body: JSON.stringify({
        action: 'offer', requestId: request.id, amount: offerAmounts[request.id], currency: 'BDT', note: offerNotes[request.id] || '',
      }) });
      setSuccess('Price offer কাস্টমারের কাছে পাঠানো হয়েছে।');
      await loadRequests();
    } catch (e) { setError(e instanceof Error ? e.message : 'Offer পাঠানো যায়নি।'); }
    finally { setSending(false); }
  };

  const confirmOffer = async (request: RequestItem, offer: Offer) => {
    if (!window.confirm('এই Provider-এর Offer Confirm করবে? Confirm করলে অন্য Offer-গুলো বাতিল হবে।')) return;
    setSending(true); setError('');
    try {
      await requestFetch('/api/requests', { method: 'PATCH', body: JSON.stringify({ requestId: request.id, offerId: offer.id }) });
      setSuccess('Offer Confirm হয়েছে। নির্বাচিত Provider-কে জানানো হয়েছে।');
      await loadRequests();
    } catch (e) { setError(e instanceof Error ? e.message : 'Offer Confirm করা যায়নি।'); }
    finally { setSending(false); }
  };

  const isHost = profile.role === 'host';
  const heading = isHost ? 'Customer Requests' : 'Create a Request';
  const totalOffers = useMemo(() => requests.reduce((sum, item) => sum + (item.offers?.length || 0), 0), [requests]);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="QAAGA Requests">
      <div className="flex max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-7">
          <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#C72B62]">QAAGA · Universal Request</p><h2 className="mt-1 text-xl font-bold text-slate-900">{heading}</h2><p className="mt-1 text-xs text-slate-500">{isHost ? 'কাস্টমারের চাহিদা দেখে নিজের Offer পাঠাও।' : 'তোমার প্রয়োজন জানাও, একাধিক Provider থেকে Offer নাও।'}</p></div>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><X size={20}/></button>
        </header>
        <div className="flex gap-2 overflow-x-auto border-b border-slate-100 px-5 py-3 sm:px-7">
          {!isHost && <button onClick={() => setView('create')} className={`rounded-full px-4 py-2 text-xs font-semibold ${view === 'create' || view === 'providers' ? 'bg-[#C72B62] text-white' : 'bg-slate-100 text-slate-600'}`}>New Request</button>}
          <button onClick={() => setView(isHost ? 'inbox' : 'offers')} className={`rounded-full px-4 py-2 text-xs font-semibold ${view === 'offers' || view === 'inbox' ? 'bg-[#C72B62] text-white' : 'bg-slate-100 text-slate-600'}`}>{isHost ? 'Incoming Requests' : `My Requests & Offers (${totalOffers})`}</button>
          <button onClick={loadRequests} className="ml-auto rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600"><RefreshCw size={13} className="inline mr-1"/>Refresh</button>
        </div>
        <main className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          {success && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</div>}
          {loading && <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><Loader2 className="animate-spin" size={18}/> Loading…</div>}

          {view === 'create' && !loading && (
            <div className="space-y-5">
              <div><label className="mb-2 block text-xs font-bold text-slate-700">What do you need?</label><div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{TYPES.map((t) => <button key={t.value} onClick={() => setServiceType(t.value)} className={`rounded-xl border p-3 text-left text-xs font-semibold ${serviceType === t.value ? 'border-[#C72B62] bg-rose-50 text-[#C72B62]' : 'border-slate-200 text-slate-600'}`}>{t.label}</button>)}</div></div>
              <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Request title</label><input value={title} onChange={e=>setTitle(e.target.value)} placeholder={serviceType === 'stay' ? 'e.g. 2-night apartment in Bashundhara' : 'e.g. AC servicing needed'} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-[#C72B62]"/></div>
              <div><label className="mb-1.5 block text-xs font-semibold text-slate-700">Location / Area *</label><div className="relative"><MapPin size={16} className="absolute left-3 top-3.5 text-slate-400"/><input value={location} onChange={e=>setLocation(e.target.value)} placeholder="Bashundhara, Dhaka" className="w-full rounded-xl border border-slate-200 py-3 pl-10 pr-4 text-sm outline-none focus:border-[#C72B62]"/></div></div>
              {serviceType === 'stay' ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div><label className="mb-1 block text-[11px] font-semibold text-slate-600">Check-in</label><input type="date" value={checkIn} onChange={e=>setCheckIn(e.target.value)} className="w-full rounded-xl border border-slate-200 px-2 py-3 text-xs"/></div>
                <div><label className="mb-1 block text-[11px] font-semibold text-slate-600">Nights</label><input type="number" min="1" value={nights} onChange={e=>setNights(e.target.value)} className="w-full rounded-xl border border-slate-200 px-2 py-3 text-xs"/></div>
                <div><label className="mb-1 block text-[11px] font-semibold text-slate-600">Room type</label><select value={roomType} onChange={e=>setRoomType(e.target.value)} className="w-full rounded-xl border border-slate-200 px-2 py-3 text-xs"><option>Entire apartment</option><option>Private room</option><option>Shared room</option><option>Studio</option><option>Villa</option></select></div>
                <div><label className="mb-1 block text-[11px] font-semibold text-slate-600">Guests</label><input type="number" min="1" value={guests} onChange={e=>setGuests(e.target.value)} className="w-full rounded-xl border border-slate-200 px-2 py-3 text-xs"/></div>
              </div> : <div><label className="mb-1 block text-xs font-semibold text-slate-700">Preferred date</label><input type="date" value={checkIn} onChange={e=>setCheckIn(e.target.value)} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm"/></div>}
              <div className="grid grid-cols-2 gap-3"><div><label className="mb-1 block text-xs font-semibold text-slate-700">Minimum budget (৳)</label><input type="number" min="0" value={budgetMin} onChange={e=>setBudgetMin(e.target.value)} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm" placeholder="Optional"/></div><div><label className="mb-1 block text-xs font-semibold text-slate-700">Maximum budget (৳)</label><input type="number" min="0" value={budgetMax} onChange={e=>setBudgetMax(e.target.value)} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm" placeholder="Optional"/></div></div>
              <div><label className="mb-1 block text-xs font-semibold text-slate-700">Requirements / Additional note</label><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} placeholder="Describe your needs, facilities, work details or special requirements…" className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-[#C72B62]"/></div>
              <button disabled={loading} onClick={findProviders} className="flex w-full items-center justify-center gap-2 rounded-full bg-[#C72B62] px-5 py-3.5 text-sm font-bold text-white hover:bg-[#ad2253]"><MapPin size={16}/> Find Matching Providers <ChevronLeft className="rotate-180" size={16}/></button>
            </div>
          )}

          {view === 'providers' && !loading && <div className="space-y-4">
            <button onClick={()=>setView('create')} className="text-xs font-semibold text-slate-500"><ChevronLeft size={14} className="inline"/> Back to request</button>
            <div className="flex items-center justify-between"><div><h3 className="font-bold text-slate-900">Matching Providers</h3><p className="text-xs text-slate-500">{providers.length} provider(s) found for {location}</p></div><button onClick={()=>setSelected(selected.length === providers.length ? [] : providers.map(p=>p.email))} className="rounded-full border border-[#C72B62] px-3 py-2 text-xs font-bold text-[#C72B62]">{selected.length === providers.length ? 'Deselect All' : 'Select All'}</button></div>
            {providers.map(p=><label key={p.email} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 hover:border-[#C72B62]"><input type="checkbox" checked={selected.includes(p.email)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,p.email]:prev.filter(x=>x!==p.email))} className="mt-1 accent-[#C72B62]"/><span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-800">{p.name}</span><span className="block text-xs text-slate-500">{p.area} · {p.listings.join(', ')}</span></span><Check size={16} className="text-emerald-600"/></label>)}
            <button disabled={!selected.length || sending} onClick={sendRequest} className="flex w-full items-center justify-center gap-2 rounded-full bg-[#C72B62] px-5 py-3.5 text-sm font-bold text-white disabled:opacity-50"><Send size={16}/>{sending ? 'Sending…' : `Send Request to ${selected.length} Provider(s)`}</button>
          </div>}

          {(view === 'offers' || view === 'inbox') && !loading && <div className="space-y-4">
            {!requests.length && <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center"><Plus size={24} className="mx-auto mb-2 text-slate-300"/><p className="text-sm font-semibold text-slate-700">No requests yet</p><p className="mt-1 text-xs text-slate-500">{isHost ? 'নতুন কাস্টমার Request এলে এখানে দেখতে পাবে।' : 'তোমার Request ও Provider Offers এখানে দেখা যাবে।'}</p></div>}
            {requests.map(r=><article key={r.id} className="rounded-2xl border border-slate-200 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2"><div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-600">{r.service_type}</span><h3 className="mt-2 font-bold text-slate-900">{r.title}</h3><p className="mt-1 text-xs text-slate-500">{r.location} · {new Date(r.created_at).toLocaleDateString()}</p></div><span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase ${r.status === 'confirmed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{r.status.replace('_',' ')}</span></div>
              <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-700">
                {Object.entries(r.details || {}).map(([key,value])=><div key={key}><b>{key.replace(/([A-Z])/g,' $1')}:</b> {String(value || '—')}</div>)}
                {r.budget_min != null || r.budget_max != null ? <div><b>Budget:</b> ৳{r.budget_min ?? '—'} – ৳{r.budget_max ?? '—'}</div> : null}
                {isHost && <div><b>Customer:</b> {r.customer_name || r.customer_email}</div>}
              </div>
              {isHost && r.status !== 'confirmed' && <div className="mt-4 space-y-2 rounded-xl border border-slate-100 p-3"><p className="text-xs font-bold text-slate-700">Send your price offer</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_2fr]"><input type="number" min="0" value={offerAmounts[r.id] ?? r.my_offer?.amount?.toString() ?? ''} onChange={e=>setOfferAmounts(p=>({...p,[r.id]:e.target.value}))} placeholder="Your price (BDT)" className="rounded-lg border border-slate-200 px-3 py-2 text-sm"/><input value={offerNotes[r.id] ?? r.my_offer?.note ?? ''} onChange={e=>setOfferNotes(p=>({...p,[r.id]:e.target.value}))} placeholder="Add a note for customer" className="rounded-lg border border-slate-200 px-3 py-2 text-sm"/></div><button disabled={sending || !offerAmounts[r.id]} onClick={()=>sendOffer(r)} className="rounded-full bg-[#C72B62] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{sending ? 'Sending…' : r.my_offer ? 'Update Offer' : 'Send Offer'}</button></div>}
              {!isHost && <div className="mt-4 space-y-2"><p className="text-xs font-bold text-slate-700">Received Offers ({r.offers?.length || 0})</p>{(r.offers || []).map(o=><div key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><div><p className="text-sm font-bold text-slate-900">৳{Number(o.amount).toLocaleString('en-BD')} <span className="text-[10px] font-normal text-slate-500">BDT</span></p><p className="text-xs text-slate-600">{o.provider_email}</p>{o.note && <p className="mt-1 text-xs text-slate-500">{o.note}</p>}</div>{r.status !== 'confirmed' ? <button disabled={sending} onClick={()=>confirmOffer(r,o)} className="rounded-full bg-emerald-600 px-3 py-2 text-xs font-bold text-white">Select & Confirm</button> : <span className="text-xs font-bold text-emerald-700">{o.status === 'selected' ? 'Confirmed' : 'Not selected'}</span>}</div>)}</div>}
            </article>)}
          </div>}
        </main>
        <footer className="border-t border-slate-100 px-5 py-3 text-[10px] text-slate-400 sm:px-7">QAAGA Request System · Provider offers are not bookings until the customer confirms.</footer>
      </div>
    </div>
  );
};
