import { createFileRoute } from "@tanstack/react-router";
import { SellerHub } from "@/components/SellerHub";
export const Route = createFileRoute("/store")({
  head:()=>({meta:[{title:'Seller Hub — PullBid Live'},{name:'description',content:'Manage your PullBid Live Marketplace store and public store sharing.'},{property:'og:title',content:'Seller Hub — PullBid Live'},{property:'og:description',content:'Manage your Marketplace store and public store link.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),
  // Optional links into a section, an order or the orders of one show; a plain /store link needs none of them.
  validateSearch: (search: Record<string, unknown>): { section?: string; tab?: string; order?: string; show?: string } => {
    const text = (key: string) => (typeof search[key] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(search[key] as string) ? (search[key] as string) : undefined);
    const out: { section?: string; tab?: string; order?: string; show?: string } = {};
    for (const key of ['section', 'tab', 'order', 'show'] as const) { const value = text(key); if (value) out[key] = value; }
    return out;
  },
  component: SellerHub
});
