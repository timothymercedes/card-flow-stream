import { tx, useTxLanguage } from '@/lib/phase2Text';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useRealtimeChannel } from '@/lib/realtime';
import { orderMatchesSearch } from '@/lib/orderList';

type Result = { id: string; title: string; detail: string; section: string; order?: string; show?: string; q?: string };
export function SellerUniversalSearch({ userId, orders, listings, streams }: { userId: string; orders: any[]; listings: any[]; streams: any[] }) {
  useTxLanguage();
  const [text, setText] = useState(''), [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const remote = useQuery({ queryKey: ['seller-universal-search', userId, q], enabled: q.length >= 2, refetchInterval: 30_000, queryFn: async () => {
    // Strip query-language punctuation. Every read is both caller-RLS scoped and explicitly seller scoped.
    const needle = q.replace(/[,%()._\\]/g, ' ').trim();
    if (!needle) return { groups: {} as Record<string, Result[]>, failed: [] as string[] };
    const uuid = /^[a-f0-9-]{36}$/i.test(needle);
    const matchingListings = listings.filter(l => orderMatchesSearch(l, needle, [l.barcode])).slice(0,50).map(l => l.id);
    const listingMatch = matchingListings.length ? `,listing_id.in.(${matchingListings.join(',')})` : '';
    const [offers, disputes, payouts] = await Promise.all([
      supabase.from('offers').select('id,listing_id,buyer_username,amount,counter_amount,status').eq('seller_id', userId).or(`buyer_username.ilike.%${needle}%,status.ilike.%${needle}%${uuid ? `,id.eq.${needle},listing_id.eq.${needle}` : ''}${listingMatch}`).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20),
      supabase.from('disputes').select('id,order_id,reason,status').eq('seller_id', userId).or(`reason.ilike.%${needle}%,status.ilike.%${needle}%${uuid ? `,id.eq.${needle},order_id.eq.${needle}` : ''}`).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20),
      supabase.from('payout_requests').select('id,amount_cents,status,requested_at,stripe_transfer_id').eq('user_id', userId).or(`stripe_transfer_id.ilike.%${needle}%${uuid ? `,id.eq.${needle}` : ''}`).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20),
    ]);
    const failed = [offers.error ? 'Offers' : '', disputes.error ? 'Disputes' : '', payouts.error ? 'Payouts' : ''].filter(Boolean);
    return { failed, groups: {
      Offers: (offers.data ?? []).map(o => ({ id: o.id, title: listings.find(l => l.id === o.listing_id)?.title ?? (o.buyer_username ? `@${o.buyer_username}` : 'Offer'), detail: `$${Number(o.counter_amount ?? o.amount).toFixed(2)} · ${o.status}`, section: 'offers', order: o.id, q: o.buyer_username ?? o.id })),
      Disputes: (disputes.data ?? []).map(o => ({ id: o.id, title: o.reason, detail: o.status, section: 'disputes', order: o.order_id ?? o.id })),
      Payouts: (payouts.data ?? []).map(o => ({ id: o.id, title: `$${(o.amount_cents / 100).toFixed(2)}`, detail: `${o.status} · ${o.id}`, section: 'payouts', order: o.id })),
    } as Record<string, Result[]> };
  } });
  useRealtimeChannel({ name: `seller-search-offers-${userId}` }, ch => ch.on('postgres_changes', { event: '*', schema: 'public', table: 'offers', filter: `seller_id=eq.${userId}` }, () => { if (q) void remote.refetch(); }));
  const groups: Record<string, Result[]> = q.length < 2 ? {} : {
    Orders: orders.filter(o => orderMatchesSearch(o, q, [o.buyer_username, o.carrier, o.label_transaction_id])).slice(0,20).map(o => ({ id: o.id, title: o.title, detail: `${o.order_number ?? o.id} · ${o.payment_status}`, section: 'orders', order: o.id, q: o.order_number ?? o.id })),
    'Inventory & Drafts': listings.filter(l => orderMatchesSearch(l, q, [l.barcode, l.auction_status])).slice(0,20).map(l => ({ id: l.id, title: l.title, detail: l.auction_status ?? 'Listing', section: 'listings', q: l.id })),
    'Live Shows': streams.filter(s => orderMatchesSearch(s, q, [s.created_at, s.scheduled_at, s.status])).slice(0,20).map(s => ({ id: s.id, title: s.title, detail: s.status, section: 'orders', show: s.id })),
    ...remote.data?.groups,
  };
  return <section className="pb-panel mb-4 p-4" aria-labelledby="seller-search-title"><h2 id="seller-search-title" className="text-sm font-bold text-primary">{tx("Universal Seller Search")}</h2><label className="mt-3 flex min-h-11 items-center gap-2 rounded-xl bg-input px-3"><Search className="size-4 shrink-0 text-muted-foreground"/><input aria-label={tx("Search your seller business")} placeholder={tx("Products, buyers, orders, tracking, shows, offers, payouts…")} value={text} onChange={e => setText(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-hidden"/></label>{q.length >= 2 && <div className="mt-3 space-y-3">{remote.isFetching && <p role="status" className="text-xs text-muted-foreground">{tx("Searching your records…")}</p>}{(remote.isError || !!remote.data?.failed.length) && <p role="alert" className="text-xs text-destructive">{tx("Some search categories could not be loaded.")} <button onClick={() => void remote.refetch()} className="underline">{tx("Try again")}</button></p>}{Object.entries(groups).filter(([, rs]) => rs.length).map(([label, rs]) => <div key={label}><h3 className="text-xs font-bold">{tx(label)}</h3><ul className="mt-1 divide-y divide-border">{rs.map(r => <li key={r.id}>{r.section === 'disputes' ? <Link to="/disputes" hash={r.id} className="block py-2 text-xs"><span className="block font-semibold">{r.title}</span><span className="text-muted-foreground">{r.detail}</span></Link> : <Link to="/store/manage/$section" params={{ section: r.section }} search={{ ...(r.order ? { order: r.order } : {}), ...(r.show ? { show: r.show } : {}), ...(r.q ? { q: r.q } : {}), ...(r.section === 'listings' ? { tab: r.detail === 'draft' ? 'draft' : r.detail === 'sold' || r.detail === 'ended' ? 'sold' : 'active' } : {}) }} className="block py-2 text-xs"><span className="block font-semibold">{r.title}</span><span className="text-muted-foreground">{r.detail}</span></Link>}</li>)}</ul>{rs.length >= 20 && <p className="text-xs text-muted-foreground">{tx("Showing the first 20 matches. Narrow your search for more.")}</p>}</div>)}{!remote.isFetching && Object.values(groups).every(rs => !rs.length) && <p className="text-xs text-muted-foreground">{tx("No matching records in the available categories.")}</p>}</div>}</section>;
}
