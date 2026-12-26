import { PagedRecords } from '@/components/admin/ManagementKit';
import { useOwnerSellerInspection, refuseSellerInspectionWrite } from "@/lib/ownerSellerPreview";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { attachOrderAddresses } from "@/lib/orderAddresses";
import { useAuth } from "@/hooks/useAuth";
import { markOrderPacked, PREP_LABEL, type PrepStatus } from "@/lib/shipping";
import { Package, Box, Truck, CheckCircle2, ScanLine, Clock, Copy, ExternalLink, Search, AlertTriangle, History } from "lucide-react";
import { PackageScanner } from "@/components/PackageScanner";
import { BatchLabelPrinter } from "@/components/BatchLabelPrinter";
import { CARRIER_STEP_LABEL, carrierStep, shippingDeadlineLabel, shippingStage, type ShippingStage } from "@/lib/smartScan";
import { getSmartScanEvidence } from "@/lib/smartScan.functions";
import { getPickupHandoffsFn } from "@/lib/pickupHandoff.functions";
import { isLocalPickupOrder } from "@/lib/pickupOrder";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";

type OrderRow = {
  id: string; title: string; buyer_id: string; buyer_username?: string | null; order_number: string | null;
  prep_status: PrepStatus; shipping_status: string | null; tracking_number: string | null; created_at: string;
  ship_name: string; ship_city: string; ship_state: string | null; ship_country?: string | null;
  shipping_due_at: string | null; is_late_shipment: boolean | null; label_url: string | null;
  first_scan_at: string | null; carrier_delivered_at: string | null; shipped_at: string | null;
};
const STAGES: { key: ShippingStage | "all"; label: string; short: string; icon: any }[] = [
  { key: "all", label: "All shipments", short: "All", icon: Package },
  { key: "awaiting", label: "Awaiting shipment", short: "Awaiting", icon: Package },
  { key: "pack", label: "Ready to pack", short: "Pack", icon: Box },
  { key: "dropoff", label: "Ready for drop-off", short: "Drop-off", icon: Truck },
  { key: "transit", label: "In transit", short: "Transit", icon: Truck },
  { key: "delivered", label: "Delivered / history", short: "History", icon: History },
  { key: "attention", label: "Needs attention", short: "Attention", icon: AlertTriangle },
];

/** Seller Hub Shipping Center: existing orders, labels and business-day rules with mandatory PB Smart Scan preparation. */
export function SellerShippingQueue() {
  const inspection = useOwnerSellerInspection();
  useTxLanguage();
  const { user } = useAuth();
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [stage, setStage] = useState<ShippingStage | "all">("all");
  const [scanner, setScanner] = useState<{ orderId: string | null; captureMode: "tracked" | "untracked" } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [verified, setVerified] = useState<Map<string, string>>(new Map());
  const loadEvidence = useServerFn(getSmartScanEvidence);
  const readPickups = useServerFn(getPickupHandoffsFn);

  async function load() {
    if (!user) return;
    if (inspection) {
      setRows(inspection.orders.filter(o => o.payment_status === "paid" && o.status !== "cancelled") as unknown as OrderRow[]);
      setVerified(new Map(inspection.evidence.flatMap(e => e.orderIds.map(id => [id, e.reference] as [string, string])))); return;
    }
    const { data } = await supabase.from("orders")
      .select("id,title,buyer_id,order_number,prep_status,shipping_status,payment_status,status,tracking_number,created_at,ship_state,ship_country,shipping_due_at,is_late_shipment,label_url,first_scan_at,carrier_delivered_at,shipped_at")
      .eq("seller_id", user.id).eq("payment_status", "paid").neq("status", "cancelled")
      .order("created_at", { ascending: false }).limit(200);
    // Local Pickup orders never appear as shipping work.
    const ids = (data ?? []).map((o) => o.id);
    const pk = ids.length ? await readPickups({ data: { orderIds: ids.slice(0, 500) } }).catch(() => []) : [];
    const pickupIds = new Set(pk.map((r) => r.orderId));
    // The order's own pickup stamp also counts, so a failed pickup-details read never turns a pickup into shipping work.
    const list = (await attachOrderAddresses(supabase, (data ?? []).filter((o) => !pickupIds.has(o.id)), { id: user.id }))
      .filter((o) => !isLocalPickupOrder(o as { id?: string | null; ship_name?: string | null; ship_address?: string | null }));
    const buyerIds = [...new Set(list.map((r) => r.buyer_id).filter((id): id is string => !!id))];
    const names = new Map<string, string>();
    if (buyerIds.length) {
      const { data: buyers } = await supabase.rpc("public_profiles_by_ids", { _ids: buyerIds });
      for (const b of buyers ?? []) names.set(b.id, b.username);
    }
    const mapped = list.map((r) => ({ ...r, buyer_username: (r.buyer_id && names.get(r.buyer_id)) || null })) as OrderRow[];
    setRows(mapped);
    if (mapped.length) {
      const evidence = await loadEvidence({ data: { orderIds: mapped.map(o => o.id) } }).catch(() => []);
      const next = new Map<string, string>();
      for (const e of evidence) if (e.status === "verified") for (const id of e.orderIds) next.set(id, e.reference);
      setVerified(next);
    } else setVerified(new Map());
  }

  useEffect(() => {
    void load();
    if (!user || inspection) return;
    const ch = supabase.channel(`seller-ship-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `seller_id=eq.${user.id}` }, () => void load()).subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, inspection]);

  const stageFiltered = stage === "all" ? rows : rows.filter((r) => shippingStage(r) === stage);
  const q = search.trim().toLowerCase();
  const filtered = useMemo(() => !q ? stageFiltered : stageFiltered.filter((r) =>
    r.id.toLowerCase().includes(q) || r.order_number?.toLowerCase().includes(q) || r.title?.toLowerCase().includes(q) ||
    r.ship_name?.toLowerCase().includes(q) || r.buyer_username?.toLowerCase().includes(q) || (!!r.tracking_number && r.tracking_number.toLowerCase().replace(/\s+/g, "").includes(q.replace(/\s+/g, "")))), [stageFiltered, q]);
  const counts = STAGES.reduce((acc, s) => { acc[s.key] = s.key === "all" ? rows.length : rows.filter((r) => shippingStage(r) === s.key).length; return acc; }, {} as Record<string, number>);
  const attention = rows.filter(o => shippingStage(o) === "attention").length;

  async function pack(id: string) {
    refuseSellerInspectionWrite(inspection);
    setBusyId(id);
    try { await markOrderPacked(id); toast.success(tx("Marked packed. Complete PB Smart Scan before drop-off.")); await load(); }
    catch (e: any) { toast.error(memberErrorText(e)); } finally { setBusyId(null); }
  }
  async function copyTracking(t: string) {
    try { await navigator.clipboard.writeText(t); toast.success(tx("Tracking copied")); } catch { toast.error(memberErrorText(null)); }
  }

  return <div className="space-y-3">
    <div className="sticky top-0 z-10 -mx-4 space-y-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur">
      <div className="flex items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold"><Package className="h-4 w-4 text-primary" /> {tx("Shipping Center")} <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">{rows.length}</span></h2>
        {attention > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-extrabold text-destructive"><Clock className="h-3 w-3" /> {tx("{{count}} need attention", { count: attention })}</span>}
        <button data-inspection-safe onClick={() => setScanner({ orderId: null, captureMode: "tracked" })} className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-xs font-extrabold text-primary-foreground"><ScanLine className="h-4 w-4" /> {tx("Bulk Smart Scan")}</button>
      </div>
      <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><input data-inspection-safe value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tx("Search order, buyer or tracking…")} className="w-full rounded-full border border-border bg-muted/40 py-2 pl-8 pr-3 text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40" /></div>
    </div>
    {!inspection && <BatchLabelPrinter orders={rows} />}
    <div className="flex gap-1.5 overflow-x-auto pb-1">{STAGES.map((s) => { const Ico = s.icon, active = stage === s.key, c = counts[s.key] ?? 0; return <button data-inspection-safe key={s.key} onClick={() => setStage(s.key)} className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}><Ico className="h-3.5 w-3.5" /><span className="hidden sm:inline">{tx(s.label)}</span><span className="sm:hidden">{tx(s.short)}</span><span className="rounded-full bg-background/30 px-1.5 text-[10px]">{c}</span></button>; })}</div>
    <p className="text-[11px] text-muted-foreground">{tx("Three-business-day deadlines, carrier selection, protection, combined shipping and seller addresses are unchanged. PB Smart Scan is preparation evidence only.")}</p>
    {filtered.length === 0 && <div className="rounded-2xl border border-dashed border-border p-8 text-center"><Package className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" /><p className="text-sm font-bold">{q ? tx("No matches") : tx("Nothing in this stage")}</p></div>}
    <ul className="space-y-2"><PagedRecords rows={filtered} as="li" label="orders">{(page) => page.map((o) => {
      const packed = ["packed", "ready_for_dropoff", "shipped"].includes(o.prep_status);
      const shipped = shippingStage(o) === "transit" || shippingStage(o) === "delivered";
      const deadline = shippingDeadlineLabel(o.shipping_due_at);
      const reference = verified.get(o.id);
      return <li key={o.id} className={`rounded-2xl border bg-card p-3 ${shippingStage(o) === "attention" ? "border-destructive/50" : "border-border"}`}>
        <div className="flex items-start justify-between gap-2"><div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{o.title}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground"><span>{o.order_number ?? o.id.slice(0, 8)}</span><span>·</span><span className="truncate">{o.ship_name}</span><span>·</span><span>{o.ship_city}{o.ship_state ? `, ${o.ship_state}` : ""}</span>{o.buyer_username && <><span>·</span><Link to="/seller/$username" params={{ username: o.buyer_username }} className="inline-flex items-center gap-0.5 text-primary">@{o.buyer_username}<ExternalLink className="h-2.5 w-2.5" /></Link></>}</p>
          {o.tracking_number && <button data-inspection-safe onClick={() => copyTracking(o.tracking_number!)} className="mt-1 inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">#{o.tracking_number}<Copy className="h-2.5 w-2.5" /></button>}
          {deadline && !shipped && <p className={`mt-1 text-[10px] font-semibold ${deadline.startsWith("Overdue") ? "text-destructive" : "text-primary"}`}><Clock className="mr-1 inline h-3 w-3" />{deadline.startsWith("Overdue by ") ? tx("Overdue by {{span}}", { span: deadline.slice(11) }) : tx("Ship within {{span}}", { span: deadline.slice(12) })} · {tx("Due {{date}}", { date: new Date(o.shipping_due_at!).toLocaleDateString() })}</p>}
          {inspection && <p className="mt-1 text-xs">Preparation: {o.prep_status} · Carrier: {o.shipping_status ?? "Unavailable"} · First carrier scan: {o.first_scan_at ?? "Not recorded"} · Delivery: {o.carrier_delivered_at ?? "Not recorded"}</p>}
          {reference && <p className="mt-1 inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary"><CheckCircle2 className="h-3 w-3" /> {tx("Package prepared (PB Smart Scan)")} · {reference}</p>}
        </div><span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-extrabold uppercase">{shipped ? tx(CARRIER_STEP_LABEL[carrierStep(o)]) : tx(PREP_LABEL[o.prep_status] ?? o.prep_status)}</span></div>
        {!shipped && <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button onClick={() => pack(o.id)} disabled={!!inspection || busyId === o.id || packed} className="min-h-9 rounded-full bg-muted px-3 py-1 text-[11px] font-bold disabled:opacity-40">{packed ? `✓ ${tx("Packed")}` : tx("Mark packed")}</button>
          <button data-inspection-safe onClick={() => setScanner({ orderId: o.id, captureMode: o.tracking_number ? "tracked" : "untracked" })} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground"><ScanLine className="h-3.5 w-3.5" />{o.tracking_number ? "PB Smart Scan" : tx("Photo-only Smart Scan")}</button>
        </div>}
        {shipped && <p className="mt-2 text-[10px] text-muted-foreground">{shippingStage(o) === "delivered" ? tx("Delivered {{time}}", { time: o.carrier_delivered_at ? new Date(o.carrier_delivered_at).toLocaleString() : tx("by genuine carrier update") }) : `${tx("Carrier tracking")}: ${tx(CARRIER_STEP_LABEL[carrierStep(o)])}${o.first_scan_at ? ` · ${new Date(o.first_scan_at).toLocaleString()}` : ""}`}</p>}
      </li>;
    })}</PagedRecords></ul>
    <PackageScanner open={!!scanner} onClose={() => { setScanner(null); void load(); }} onScanned={() => void load()} bulk={scanner?.orderId === null} orderId={scanner?.orderId ?? null} captureMode={scanner?.captureMode ?? "tracked"} />
  </div>;
}
