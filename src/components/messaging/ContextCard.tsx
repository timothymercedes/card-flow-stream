import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Gavel, Package, Radio, Tag, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeTable } from '@/hooks/useRealtimeTable';

export type MessageContext = { type: "order" | "listing" | "offer" | "auction"; id: string };
export function parseContext(raw: string | null | undefined): MessageContext | null {
  const m = /^(order|listing|offer|auction):([0-9a-f-]{36})$/i.exec(raw ?? "");
  return m ? { type: m[1].toLowerCase() as MessageContext["type"], id: m[2] } : null;
}

const STATUS: Record<string, string> = {
  pending_shipment: "Not shipped yet", label_created: "Label created", shipped: "Shipped", in_transit: "In transit",
  delivered: "Delivered", delivery_failed: "Delivery failed", returned: "Returned", lost_package: "Reported lost",
};

/** What the conversation is about. Details come from the caller's own access: order and tracking show only to its buyer and seller. */
export function ContextCard({ context, compact }: { context: MessageContext; compact?: boolean }) {
  const { user } = useAuth();
  const [revision, setRevision] = useState(0);
  const table = context.type === 'order' ? 'orders' : context.type === 'listing' ? 'listings' : context.type === 'offer' ? 'offers' : 'live_streams';
  useRealtimeTable({ name: `message-context-${context.type}-${context.id}`, table, filter: `id=eq.${context.id}`, enabled: !!user, debounceMs: 150 }, () => setRevision(r => r + 1));
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRevision(r => r + 1); };
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [user?.id, context.id]);
  const [info, setInfo] = useState<{ title: string; lines: string[]; trackingUrl?: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false; setInfo(null);
    (async () => {
      const db = supabase as any;
      if (context.type === "order") {
        const { data: o } = await db.from("orders").select("id, title, order_number, shipping_status, tracking_number, carrier, tracking_url, payment_status").eq("id", context.id).maybeSingle();
        if (cancelled || !o) return;
        const lines = [STATUS[o.shipping_status] ?? "Order placed"];
        if (o.tracking_number) lines.push(`${o.carrier ? `${o.carrier} ` : ""}tracking ${o.tracking_number}`);
        setInfo({ title: `Order ${o.order_number ? `#${o.order_number}` : ""} ${o.title ? `· ${o.title}` : ""}`.trim(), lines, trackingUrl: /^https:\/\//.test(o.tracking_url ?? "") ? o.tracking_url : null });
      } else if (context.type === "listing") {
        const { data: l } = await db.from("listings").select("id, title, price").eq("id", context.id).maybeSingle();
        if (!cancelled && l) setInfo({ title: l.title || "Listing", lines: l.price != null ? [`$${Number(l.price).toFixed(2)}`] : [] });
      } else if (context.type === "offer") {
        const { data: f } = await db.from("offers").select("id, amount, status, listing_id").eq("id", context.id).maybeSingle();
        if (!cancelled && f) setInfo({ title: `Offer of $${Number(f.amount).toFixed(2)}`, lines: [String(f.status)] });
      } else {
        const { data: s } = await db.from("live_streams").select("id, title").eq("id", context.id).maybeSingle();
        if (!cancelled && s) setInfo({ title: s.title || "Live show", lines: [] });
      }
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [context.type, context.id, user?.id, revision]);

  const Icon = context.type === "order" ? Package : context.type === "listing" ? Tag : context.type === "offer" ? Gavel : Radio;
  const label = context.type === "order" ? "Order" : context.type === "listing" ? "Listing" : context.type === "offer" ? "Offer" : "Live show";
  const body = (
    <span className="flex min-w-0 items-center gap-2">
      <Icon className="h-4 w-4 shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="block truncate text-xs font-bold">{info?.title || label}</span>
        {!compact && info?.lines.map((l) => <span key={l} className="block truncate text-[11px] text-muted-foreground">{l}</span>)}
      </span>
    </span>
  );
  const cls = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-card/90 px-3 py-2 text-left text-foreground ring-1 ring-border";
  return (
    <div className={cls}>
      {context.type === "listing" ? <Link to="/market/$id" params={{ id: context.id }} className="min-w-0">{body}</Link>
        : context.type === "auction" ? <Link to="/live/$id" params={{ id: context.id }} className="min-w-0">{body}</Link>
        : context.type === "order" ? <Link to="/orders" className="min-w-0">{body}</Link> : body}
      {!compact && info?.trackingUrl && (
        <a href={info.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-muted px-2 py-1 text-[11px] font-semibold"><Truck className="h-3 w-3" /> Track</a>
      )}
    </div>
  );
}
