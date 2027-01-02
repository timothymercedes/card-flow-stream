import { STANDARD_RATE_BPS } from "@/lib/sellerTiers";
import { sellerWorkTab } from "@/lib/orderList";
import { CountBadge } from "@/components/CountBadge";
import { useQuery } from '@tanstack/react-query';
import { getSellerPerformance } from '@/lib/sellerManagement.functions';
import { useNavigate } from '@tanstack/react-router';
import { SellerManagementOverview } from '@/components/seller/SellerManagementOverview';
import { SellerUniversalSearch } from '@/components/seller/SellerUniversalSearch';
import { SellerBulkOrders } from '@/components/seller/SellerBulkOrders';
import { ManagementPagination } from '@/components/ManagementPagination';
import { managementPage, readManagementRows } from '@/lib/managementLists';
import { performanceMetrics, SELLER_MANAGEMENT, sellerSectionTitle } from '@/lib/sellerManagement';
import { OrderTrackingHistory } from "@/components/OrderTrackingHistory";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { ListControls } from "@/components/ListControls";
import { ORDER_SORTS, ORDER_SORT_LABEL, orderMatchesSearch, sortOrders, type OrderSort } from "@/lib/orderList";
import { StaffPortalSwitch } from "@/components/StaffPortalSwitch";
import { ScrollStrip } from "@/components/ScrollStrip";
import { useOwnerSellerInspection, refuseSellerInspectionWrite } from "@/lib/ownerSellerPreview";
import { OwnerInspectionShipment, OwnerInspectionCustomization } from "@/components/OwnerInspectionParts";
import { recordMediaReference } from '@/lib/storageMedia';
import { StorageImage } from '@/components/StorageMedia';
import { HandCoins } from "lucide-react";
import { SellerOffersSales } from "@/components/SellerOffersSales";
import { PageTitle } from "@/components/PageKit";
import { LayoutDashboard as HeroIcon } from "lucide-react";
import { BatchLabelPrinter } from "@/components/BatchLabelPrinter";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { isPlausibleTracking } from "@/lib/listingScreening";
import { registerOrderTrackingFn } from "@/lib/orderTracking.functions";
import { MANUAL_CARRIER_OPTIONS, resolveManualCarrier } from "@/lib/carrierTracking";
import { Link, useRouterState } from "@tanstack/react-router";
import { SellerCommissionCard } from "@/components/SellerCommissionCard";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { refundOrderAction } from "@/lib/order-actions.functions";
import { getConnectEnvironment, getMyConnectStatus } from "@/lib/stripe-connect.functions";
import { supabase } from "@/integrations/supabase/client";
import { ORDER_MEMBER_COLUMNS, attachOrderAddresses, orderAddressOpenToSeller, sellerAddressNote } from "@/lib/orderAddresses";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { ShowSummaryCard } from "@/components/ShowSummaryCard";
import {
  Package, Truck, CheckCircle2, Star, Store as StoreIcon,
  ListChecks, Radio, DollarSign, MessageSquare, Box, XCircle,
  AlertTriangle, RotateCcw, ScanLine, ShieldCheck, Ticket, LayoutDashboard,
  Palette, BarChart3, Settings2, Wallet,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRealtimeChannel } from "@/lib/realtime";
import { toast } from "sonner";
import { getShippoRates, buyShippoLabel, refundShippoLabel } from "@/lib/shippo.functions";
import { markEnvelopeMailedFn } from "@/lib/envelopeRelease.functions";
import { PickupHandoffPanel, usePickupHandoffs } from "@/components/PickupHandoffPanel";
import { ContinuePickup } from "@/components/pickup/ContinuePickup";
import { usePickupSummaries } from "@/components/pickup/usePickupSummaries";
import { isLocalPickupOrder } from "@/lib/pickupOrder";
import { labelRefundable } from "@/lib/shippingProtection";
import { SignatureWaiverSetting } from "@/components/SignatureWaiverSetting";
import { LABEL_PACKAGES, missingMeasures, packageMeasure, packagesFor, recommendPackage, type LabelPackageKey, type Measure, type PackItem } from "@/lib/labelPackaging";
import { OrderCancellation } from "@/components/OrderCancellation";
import { OrderReturnPanel } from "@/components/OrderReturnPanel";
import { getListingPriceDisplay } from "@/lib/listingDisplay";
import { useTutorialMode } from "@/lib/tutorialMode";
import { demoListings, demoOrders, demoSellerAnalytics } from "@/lib/tutorialDemoData";
import { LiveNowPill } from "@/components/ReturnToLiveBadge";
import { UnifiedFinancialCenter } from "@/components/UnifiedFinancialCenter";
import { SellerWalletSummary } from "@/components/SellerWalletSummary";
import { orderIsRealizedSale, orderWasPaid, sellerOrderMoney, sellerSalesSummary } from "@/lib/sellerOrderMoney";
import { StoreCouponsManager } from "@/components/StoreCouponsManager";
import { OwnerStoreSharing } from '@/components/OwnerStoreSharing';
import { LiveShippingSettingsCard } from '@/components/LiveShippingSettingsCard';
import { PUBLIC_LIVE_STREAM_COLUMNS } from '@/lib/liveStreamAccess';
import { attachSellerCommission } from '@/lib/sellerLedger';
import { SellerRatePanel } from "@/components/seller/SellerRatePanel";
import { SellerGrowthDashboard } from "@/components/seller/SellerGrowthDashboard";
import { OrderProgress } from "@/components/OrderProgress";
import { OtherSourceOrders } from "@/components/OtherSourceOrders";
import { SellerActionCenter } from "@/components/seller/SellerActionCenter";
import { EnvelopeMailing } from "@/components/seller/EnvelopeMailing";
import { PackageScanner } from "@/components/PackageScanner";
import { LabelActions } from "@/components/seller/LabelActions";
import { manageSearchAfter, type ManageSearchPatch } from "@/lib/sellerManageSearch";
import { useOpenLabelReprints } from "@/hooks/useLabelReprints";
import { envelopePostagePrintedFn, labelFilesOpenedFn } from "@/lib/shippingProviders.functions";
import { ShippingStages } from "@/components/seller/ShippingStages";
import { ReturnAddressPicker } from "@/components/seller/ReturnAddressPicker";
import { sellerLabelAccessProblem, hasShippingLabel, sellerShippingActions } from "@/lib/shippingStages";
import { ShippingCenter } from "@/components/seller/ShippingCenter";
import { SmartBundlesPanel } from "@/components/seller/SmartBundlesPanel";
import { SellerPhoneNav, type SellerPhoneTab } from "@/components/seller/SellerPhoneNav";
import { ORDER_SOURCE_LABEL, orderFromSource, orderSource, type OrderSource } from "@/lib/orderList";
import { liveBuyerService } from "@/lib/shippingMargin";
import { winDisplayTitle } from "@/lib/paymentRecovery";
import { MoreHorizontal } from "lucide-react";
import { Award } from "lucide-react";

// Used only to estimate an order whose fee is not recorded yet: the Standard rate, the highest any seller pays.
const COMMISSION = STANDARD_RATE_BPS / 10_000;
/** What the buyer was charged for this order: the recorded charge, else the order amount (which already includes shipping). */
const orderChargedDollars = (o: { final_charged_total_cents?: number | null; amount?: number | string | null }) => (Number(o.final_charged_total_cents) > 0 ? Number(o.final_charged_total_cents) / 100 : Number(o.amount || 0));

type Section = "overview" | "business" | "performance" | "activity" | "pickup" | "disputes" | "mystore" | "listings" | "orders" | "offers" | "live" | "shipping" | "payouts" | "rate" | "analytics" | "coupons" | "reviews" | "settings";

// One name per section everywhere: a section listed in SELLER_MANAGEMENT takes its title from there.
const SECTIONS: { k: Section; label: string; icon: any }[] = ([
  { k: "overview", label: "Overview", icon: LayoutDashboard },
  { k: "business", label: "Business Overview", icon: BarChart3 },
  { k: "orders", label: "Orders", icon: Package },
  { k: "listings", label: "Inventory & Listings", icon: ListChecks },
  { k: "offers", label: "Offers", icon: HandCoins },
  { k: "live", label: "Live Auctions", icon: Radio },
  { k: "shipping", label: "Shipping Center", icon: Box },
  { k: "pickup", label: "Local Pickup", icon: Package },
  { k: "payouts", label: "Sales & Wallet", icon: Wallet },
  { k: "analytics", label: "Sales Analytics", icon: BarChart3 },
  { k: "rate", label: "Seller Tier & Benefits", icon: Award },
  { k: "performance", label: "Seller Performance", icon: Award },
  { k: "mystore", label: "Store Management", icon: StoreIcon },
  { k: "coupons", label: "Marketing & Promotions", icon: Ticket },
  { k: "reviews", label: "Reviews", icon: MessageSquare },
  { k: "disputes", label: "Disputes & Returns", icon: MessageSquare },
  { k: "activity", label: "Recent Activity", icon: ListChecks },
  { k: "settings", label: "Settings", icon: Settings2 },
] as { k: Section; label: string; icon: any }[]).map((s) => ({ ...s, label: sellerSectionTitle(s.k, s.label) }));

/** Reports only: the same sales figures as Sales & Wallet for a chosen period. No balances and no bank controls here. */
function SellerSalesReport({ orders, onOpenWallet }: { orders: any[]; onOpenWallet: () => void }) {
  const [days, setDays] = useState<7 | 30 | 90 | 0>(30);
  const rows = useMemo(() => {
    if (!days) return orders;
    const cutoff = Date.now() - days * 86400000;
    return orders.filter((o) => { const t = Date.parse(o.paid_at || o.created_at || ""); return Number.isFinite(t) && t >= cutoff; });
  }, [orders, days]);
  const sum = useMemo(() => sellerSalesSummary(rows, COMMISSION), [rows]);
  const sold = rows.filter((o) => orderIsRealizedSale(o)).length;
  const money = (n: number) => `$${n.toFixed(2)}`;
  const cells: [string, string, string][] = [
    ["Gross captured item sales", money(sum.grossPaid), "Items buyers paid for, including sales later refunded."],
    ["Refunds", money(sum.refunds), "Item amounts returned to buyers."],
    ["Net item sales", money(sum.netSales), "Gross captured sales minus refunds."],
    ["Fees you paid", money(sum.fees), "Commission and any card processing charged to you."],
    ["Your earnings", money(sum.earnings), "Standing sales after fees. Unpaid, cancelled and refunded orders earn $0.00."],
    ["Shipping collected", money(sum.shippingCollected), "Paid by buyers; never part of sales or commission."],
    ["Standing sales", String(sold), "Paid orders that were not cancelled or refunded."],
  ];
  return <section data-testid="seller-sales-report" aria-labelledby="seller-sales-report-title" className="pb-panel p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="seller-sales-report-title" className="font-bold text-primary">Sales report</h2>
      <div role="group" aria-label="Report period" className="flex flex-wrap gap-1.5">{([[7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "All time"]] as const).map(([d, label]) =>
        <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`min-h-11 rounded-full px-3 text-xs font-bold ${days === d ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{label}</button>)}</div>
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{cells.map(([label, value, note]) => <div key={label} className="rounded-xl bg-muted p-3"><dt className="text-xs font-semibold text-muted-foreground">{label}</dt><dd className="text-lg font-black tabular-nums">{value}</dd><p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{note}</p></div>)}</dl>
    <p className="mt-3 text-sm text-muted-foreground">Balances, holds, withdrawals and bank details are in <button type="button" onClick={onOpenWallet} className="font-semibold text-primary underline">Sales &amp; Wallet</button>.</p>
  </section>;
}

/** Exact date and time for an order event, in the seller's own time zone. */
const orderWhen = (v?: string | null) => (v ? new Date(v).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "date not recorded");

function StatusIcon({ s }: { s: string }) {
  if (s === "delivered") return <CheckCircle2 className="h-4 w-4 text-primary" />;
  if (s === "shipped") return <Truck className="h-4 w-4 text-primary" />;
  return <Package className="h-4 w-4 text-muted-foreground" />;
}

import { OrderStatusPill } from "@/components/OrderStatusPill";
function PaymentStatusBadge({ s }: { s: string }) {
  const map: Record<string, { l: string; cls: string }> = {
    awaiting_payment: { l: "Awaiting", cls: "bg-amber-500/15 text-amber-400" },
    processing: { l: "Processing", cls: "bg-sky-500/15 text-sky-400" },
    paid: { l: "Paid", cls: "bg-primary/15 text-primary" },
    failed: { l: "Failed", cls: "bg-destructive/15 text-destructive" },
    chargeback: { l: "Chargeback", cls: "bg-destructive/20 text-destructive" },
    refunded: { l: "Refunded", cls: "bg-muted text-muted-foreground" },
    resolved: { l: "Resolved", cls: "bg-emerald-500/15 text-emerald-400" },
  };
  const v = map[s] || map.awaiting_payment;
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${v.cls}`}>{v.l}</span>;
}

/** Which Seller Hub tab an open order belongs to. Unpaid orders never count as "Needs Shipping". */
const orderTabOf = sellerWorkTab;

function SubTabs<T extends string>({ tabs, value, onChange }: { tabs: { k: T; l: string; n?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollStrip className="mb-3" label="Seller Hub sections" items={tabs.map((t) => ({ key: t.k, label: t.l }))} current={value} onPick={(k) => onChange(k as T)}><div className="flex gap-1 rounded-lg bg-muted p-1">
      {tabs.map((t) => (
        <button
          key={t.k} type="button" aria-pressed={value === t.k}
          data-inspection-safe onClick={() => onChange(t.k)}
          className={`flex-1 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-semibold ${value === t.k ? "bg-background shadow" : "text-muted-foreground"}`}
        >
          {t.l}{typeof t.n === "number" ? ` (${t.n})` : ""}
        </button>
      ))}
    </div></ScrollStrip>
  );
}

function KpiCard({ label, value, tone, onClick }: { label: string; value: string; tone?: "primary" | "destructive" | "amber"; onClick: () => void }) {
  const valueCls = tone === "destructive" ? "text-destructive" : tone === "amber" ? "text-amber-400" : tone === "primary" ? "text-primary" : "";
  const wrapCls = tone === "primary" ? "bg-primary/10 ring-1 ring-primary/30" : "bg-muted/40";
  const labelCls = tone === "primary" ? "text-primary/80" : "text-muted-foreground";
  return (
    <button data-inspection-safe onClick={onClick} className={`rounded-lg p-2 text-center transition hover:brightness-110 active:scale-[0.98] ${wrapCls}`}>
      <p className={`text-[10px] uppercase tracking-wider ${labelCls}`}>{label}</p>
      <p className={`text-base font-black tabular-nums ${valueCls}`}>{value}</p>
    </button>
  );
}

type KpiKey = "gross" | "fees" | "net" | "pending" | "refund" | "cancelled";

const KPI_TITLES: Record<KpiKey, string> = {
  gross: "Gross Paid Sales (refunded sales stay listed)", fees: "Fees on standing sales", net: "Net Earnings",
  pending: "Pending (paid, not delivered)", refund: "Refunds", cancelled: "Cancelled Orders",
};

function KpiDrillModal({
  open, onClose, orders, buyerMap,
}: {
  open: KpiKey | null;
  onClose: () => void;
  orders: any[];
  buyerMap: Record<string, { u: string; n: string }>;
}) {
  const COMM = 0.05;
  const [q, setQ] = useState("");
  const [month, setMonth] = useState<string>("all"); // "all" or "YYYY-MM"

  useEffect(() => { if (open) { setQ(""); setMonth("all"); } }, [open]);

  const base = open == null ? [] : orders.filter((o) => {
    if (open === "refund") return o.payment_status === "refunded";
    if (open === "cancelled") return o.status === "cancelled";
    if (open === "pending") return o.payment_status === "paid" && o.status !== "delivered" && o.status !== "cancelled";
    // Gross paid sales keep refunded sales in the list for the record; fees and earnings only sales that still stand.
    // Unpaid orders are never in any of them.
    return open === "gross" ? orderWasPaid(o) : orderIsRealizedSale(o);
  });

  // Month options derived from this category's full history.
  const months = useMemo(() => {
    const set = new Set<string>();
    for (const o of base) {
      if (!o.created_at) continue;
      const d = new Date(o.created_at);
      set.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    return Array.from(set).sort().reverse();
  }, [base]);

  const list = base.filter((o) => {
    if (month !== "all") {
      const d = o.created_at ? new Date(o.created_at) : null;
      const key = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : "";
      if (key !== month) return false;
    }
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      const buyer = buyerMap[o.buyer_id];
      const hay = [
        o.title, o.order_number, o.id, o.tracking_number, o.ship_name,
        buyer?.u, buyer?.n,
      ].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const isCompleted = (o: any) => o.status === "delivered";

  const fmtMonth = (m: string) => {
    const [y, mo] = m.split("-");
    return new Date(Number(y), Number(mo) - 1, 1).toLocaleString(undefined, { month: "long", year: "numeric" });
  };

  return (
    <Dialog open={open != null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{open ? KPI_TITLES[open] : ""}</DialogTitle>
          <p className="text-[11px] text-muted-foreground">
            Tile totals reset every 7 days · full history below
          </p>
        </DialogHeader>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, order #, buyer…"
            className="flex-1 rounded-md bg-muted/40 px-3 py-2 text-xs outline-none ring-1 ring-border focus:ring-primary"
          />
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-md bg-muted/40 px-3 py-2 text-xs outline-none ring-1 ring-border focus:ring-primary"
          >
            <option value="all">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>{fmtMonth(m)}</option>
            ))}
          </select>
        </div>

        {list.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No orders match.</p>
        ) : (
          <ul className="max-h-[55dvh] space-y-2 overflow-y-auto pr-1">
            {list.map((o) => {
              const amt = Number(o.amount || 0);
              const fee = o.platform_fee_cents != null ? Number(o.platform_fee_cents) / 100 : amt * COMM;
              const processing = Number(o.seller_processing_fee_cents || 0) / 100;
              // An order that was never paid, or was cancelled or refunded, earned nothing.
              const net = !(orderIsRealizedSale(o) && orderWasPaid(o)) ? 0 : o.seller_payout_amount != null ? Number(o.seller_payout_amount) : Math.max(0, amt - Number(o.shipping_amount || 0) - fee - processing);
              const buyer = buyerMap[o.buyer_id];
              const completed = isCompleted(o);
              return (
                <li key={o.id} className="rounded-lg bg-muted/40 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{o.title}</p>
                      <p className="text-[11px] text-muted-foreground">
                        @{buyer?.u ?? "buyer"}{buyer?.n ? ` · ${buyer.n}` : ""}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {new Date(o.created_at).toLocaleString()}
                        {o.order_number ? ` · #${o.order_number}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold tabular-nums">${amt.toFixed(2)}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {open === "fees" ? `Fee -$${fee.toFixed(2)}` :
                         open === "net" ? `Net $${net.toFixed(2)}` :
                         o.status}
                      </p>
                    </div>
                  </div>
                  {completed && (
                    <div className="mt-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                      <p className="font-semibold text-foreground">Completed · delivered</p>
                      {o.ship_name && <p>Ship to: {o.ship_name}</p>}
                      {o.tracking_number && <p>Tracking: {o.tracking_number}</p>}
                      {o.delivered_at && <p>Delivered {new Date(o.delivered_at).toLocaleDateString()}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function SellerHub({ initialSection }: { initialSection?: string } = {}) {
  useTxLanguage();
  const inspection = useOwnerSellerInspection();
  const { user, profile } = useAuth();
  const notifyActivity = useServerFn(notifyActivityFn);
  const tutorial = useTutorialMode();
  const searchStr = useRouterState({ select: (st) => st.location.searchStr });

  // Data
  const [orders, setOrders] = useState<any[]>([]);
  // Local pickup orders are handed over with the buyer's code instead of being shipped.
  const pickups = usePickupHandoffs((inspection ? [] : orders).map((o) => String(o.id)).filter((id) => /^[0-9a-f-]{36}$/i.test(id)));
  const pickupCards = usePickupSummaries(!inspection && Object.keys(pickups).length > 0);
  const isPickup = (o: { id?: string | null; ship_name?: string | null; ship_address?: string | null }) => isLocalPickupOrder(o, pickups);
  const [listings, setListings] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [streams, setStreams] = useState<any[]>([]);
  const [payoutStatus, setPayoutStatus] = useState<string>("not_started");
  const [sellerStanding, setSellerStanding] = useState<{ payout_hold?: boolean; late_shipment_count?: number; visibility_penalty_until?: string | null; selling_restricted_until?: string | null }>({});
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [pweSettings, setPweSettings] = useState({ enabled: true, max: 20, price: 0.99, stamp: 0.78 });
  const [savingPwe, setSavingPwe] = useState(false);
  const [envelopeOpen, setEnvelopeOpen] = useState<Record<string, boolean>>({});
  /** The return address picked for each order's label (null = the profile address). */
  const [returnAddr, setReturnAddr] = useState<Record<string, string | null>>({});
  const [phoneMore, setPhoneMore] = useState(false);

  // UI
  const navigate = useNavigate();
  const [section, setSectionState] = useState<Section>("overview");
  const setSection = (next: Section) => { setSectionState(next); void navigate(next === 'overview' ? { to: '/store' } : { to: '/store/manage/$section', params: { section: next } }); };
  const [recordPage, setRecordPageState] = useState(1);
  const labelReprints = useOpenLabelReprints();
  const updateManageSearch = (patch: ManageSearchPatch) => {
    void navigate({ to: '/store/manage/$section', params: { section }, replace: true, search: manageSearchAfter(new URLSearchParams(window.location.search), patch) });
  };
  const setRecordPage = (n: number) => { setRecordPageState(n); updateManageSearch({ page:n }); };
  const [ordersReadFailed, setOrdersReadFailed] = useState(false);

  const [expandedSellerOrders, setExpandedSellerOrders] = useState<Record<string,boolean>>({});
  const [focusOrder, setFocusOrder] = useState<string | null>(null);
  // Arriving from a show that just ended: only that show's orders, with its summary on top.
  const [showFilter, setShowFilter] = useState<string | null>(null);
  // Existing notice links keep working; the new overview remains the default landing section.
  useEffect(() => {
    const open = () => {
      const q = new URLSearchParams(searchStr);
      const h = window.location.hash.replace(/^#/, "") || q.get("section") || initialSection || "overview";
      if ([...SECTIONS.map(s => s.k), 'business','performance','activity','pickup','disputes'].includes(h)) setSectionState(h as Section);
      else setSectionState('overview');
      setRecordPageState(Math.max(1, Number(q.get('page')) || 1));
      setOrderQueryState(q.get('q') || ''); setListingQueryState(q.get('q') || '');
      if (h === 'live' && ['upcoming','history','tools'].includes(q.get('tab') || '')) setLiveTabState(q.get('tab') as typeof liveTab);
      else if (h === 'live') setLiveTabState('upcoming');
      setOrderSourceFilterState(['marketplace','live','pb_store','bazaar','trade'].includes(q.get('src') ?? '') ? q.get('src') as OrderSource : 'all');
      setOrderSortState(['oldest','price_high','price_low'].includes(q.get('sort') ?? '') ? q.get('sort') as OrderSort : 'newest');
      setListingSortState(['oldest','price_high','price_low'].includes(q.get('sort') ?? '') ? q.get('sort') as OrderSort : 'newest');
      if (h === 'pickup') setOrdersTabState('pickup');
      else if (['awaiting','to_ship','pickup','shipped','delivered','cancelled','refunded','failed'].includes(q.get('tab') || '')) setOrdersTabState(q.get('tab') as typeof ordersTab);
      if (h === 'orders' && q.get('order')) { setOrdersTabState('all' as typeof ordersTab); setOrderQueryState(q.get('q') || q.get('order') || ''); }
      if (h === 'listings' && ['active','draft','scheduled','sold'].includes(q.get('tab') || '')) setListingsTabState(q.get('tab') as typeof listingsTab);
      // Pickup notices open the exact order: ?section=orders&tab=pickup&order=<id>
      if (q.get("tab") === "pickup") setOrdersTabState("pickup");
      setFocusOrder(q.get("order"));
      const show = q.get("show");
      setShowFilter(show && /^[0-9a-f-]{36}$/i.test(show) ? show : null);
    };
    open(); window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
    // A sale alert's View Order changes only the address when the Seller Hub is already open.
  }, [searchStr, initialSection]);
  const [listingsTab, setListingsTabState] = useState<"active" | "draft" | "scheduled" | "sold">("active");
  const [labelOpen, setLabelOpen] = useState<Record<string, boolean>>({});
  const [orderSourceFilter, setOrderSourceFilterState] = useState<OrderSource>("all");
  const [ordersTab, setOrdersTabState] = useState<"all" | "awaiting" | "to_ship" | "pickup" | "shipped" | "delivered" | "cancelled" | "refunded" | "failed">("to_ship");
  const [orderQuery, setOrderQueryState] = useState(""); const [orderSort, setOrderSortState] = useState<OrderSort>("newest");
  const setOrderQuery = (q: string) => { setOrderQueryState(q); updateManageSearch({ q }); };
  const [listingQuery, setListingQueryState] = useState(""); const [listingSort, setListingSortState] = useState<OrderSort>("newest");
  const setListingQuery = (q: string) => { setListingQueryState(q); updateManageSearch({ q }); };
  const [kpiOpen, setKpiOpen] = useState<null | "gross" | "fees" | "net" | "pending" | "refund" | "cancelled">(null);
  const [walletTab, setWalletTab] = useState<"financials" | "history">("financials");
  // Opening Sales & Wallet from the menu always starts on the overview; only the Payout History button opens history.
  useEffect(() => { if (section !== "payouts") setWalletTab("financials"); }, [section]);
  const [buyerMap, setBuyerMap] = useState<Record<string, { u: string; n: string }>>({});
  const [liveTab, setLiveTabState] = useState<"upcoming" | "history" | "tools">("upcoming");
  const [shippingTab, setShippingTab] = useState<"presets" | "auto" | "combined" | "caps" | "carriers">("presets");
  

  const setOrdersTab = (tab: typeof ordersTab) => { setOrdersTabState(tab); updateManageSearch({ tab }); };
  const setListingsTab = (tab: typeof listingsTab) => { setListingsTabState(tab); updateManageSearch({ tab }); };
  const setLiveTab = (tab: typeof liveTab) => { setLiveTabState(tab); updateManageSearch({ tab }); };
  const setOrderSourceFilter = (src: OrderSource) => { setOrderSourceFilterState(src); updateManageSearch({ src }); };
  const setOrderSort = (sort: OrderSort) => { setOrderSortState(sort); updateManageSearch({ sort }); };
  const setListingSort = (sort: OrderSort) => { setListingSortState(sort); updateManageSearch({ sort }); };

  // Per-order shipping label state
  const [tracking, setTracking] = useState<Record<string, string>>({});
  const [carrier, setCarrier] = useState<Record<string, string>>({});
  const [rates, setRates] = useState<Record<string, any[]>>({});
  const [customDims, setCustomDims] = useState<Record<string, { weightOz: string; lengthIn: string; widthIn: string; heightIn: string }>>({});
  const [protectionInfo, setProtectionInfo] = useState<Record<string, { insuredUsd: number; signature: boolean; required: boolean; addressVerified: boolean }>>({});
  const [ratesLoading, setRatesLoading] = useState<Record<string, boolean>>({});
  const [labelUrls, setLabelUrls] = useState<Record<string, string>>({});
  // Orders whose envelope postage is already printed. That fact lives in the order's shipping history, so it is asked for here.
  const [packageScanner, setPackageScanner] = useState<{ orderId: string; captureMode: "tracked" | "untracked" } | null>(null);
  const [envelopePrinted, setEnvelopePrinted] = useState<Record<string, boolean>>({});
  const loadEnvelopePrinted = useServerFn(envelopePostagePrintedFn);
  // Open cancel requests from buyers on the seller's own orders, so the order card itself says one is waiting.
  const [cancelRequests, setCancelRequests] = useState<Record<string, "pending" | "escalated">>({});
  const [labelOpened, setLabelOpened] = useState<Record<string, boolean>>({});
  const loadLabelOpened = useServerFn(labelFilesOpenedFn);
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (id) setLabelOpened((m) => ({ ...m, [id]: true })); };
    window.addEventListener("pbl:label-opened", on);
    return () => window.removeEventListener("pbl:label-opened", on);
  }, []);
  // Packaging: the package the seller picked per order, and what is known about each ordered product.
  const [pkg, setPkg] = useState<Record<string, LabelPackageKey>>({});
  const [listingFacts, setListingFacts] = useState<Record<string, any>>({});
  const [cancelOrder, setCancelOrder] = useState<any | null>(null);
  const [refunding, setRefunding] = useState<string | null>(null);
  const refundOrderServer = useServerFn(refundOrderAction);
  const markEnvelopeMailed = useServerFn(markEnvelopeMailedFn);
  const registerOrderTracking = useServerFn(registerOrderTrackingFn);
  const connectEnvironment = useServerFn(getConnectEnvironment);
  const connectStatus = useServerFn(getMyConnectStatus);

  async function refundBuyer(o: any) {
    refuseSellerInspectionWrite(inspection);
    if (!window.confirm(`Refund $${orderChargedDollars(o).toFixed(2)} to ${o.ship_name || "the buyer"}? This pulls funds back from your payout and cannot be undone.`)) return;
    setRefunding(o.id);
    try {
      const res = await refundOrderServer({ data: { orderId: o.id, reason: "Seller-issued refund" } });
      if (res?.refunded) {
        toast.success("Refund issued — buyer notified");
        load();
      } else {
        console.warn("refund not completed", res?.reason);
        toast.error("The refund did not go through, and the buyer was not refunded. Nothing changed on the order. Please try again; if it keeps failing, contact support.");
      }
    } catch (e: any) {
      console.warn("refund not completed", e?.message);
      toast.error("The refund did not go through, and the buyer was not refunded. Nothing changed on the order. Please try again; if it keeps failing, contact support.");
    } finally {
      setRefunding(null);
    }
  }
  const [recommended, setRecommended] = useState<Record<string, string | null>>({});
  // The label the seller is about to generate, what is still missing for a price, and a purchase in progress.
  const [pickedRate, setPickedRate] = useState<Record<string, string>>({});
  const [rateProblem, setRateProblem] = useState<Record<string, string | null>>({});
  const [buyingLabel, setBuyingLabel] = useState<string | null>(null);

  async function load() {
    if (!user) return;
    if (inspection) {
      setOrders(inspection.orders); setListings(inspection.listings); setReviews(inspection.reviews); setStreams([]);
      setPayoutStatus("inspection"); return;
    }
    if (tutorial) {
      setOrders(demoOrders.map((o) => ({ ...o, title: demoListings.find((l) => l.id === o.listing_id)?.title ?? "Demo order", amount: o.total_cents / 100, status: o.status === "paid" ? "pending" : o.status, payment_status: "paid", buyer_id: o.buyer, category: "pokemon", quantity: 1 })));
      setListings(demoListings.map((l) => ({ ...l, price: l.price_cents / 100, auction_status: "active", status: "active", image_url: null })));
      setReviews([{ id: "r1", rating: 5, body: "Fast shipping and clean packaging.", buyer_username: "card_hunter22", created_at: new Date().toISOString() }]);
      setPayoutStatus("complete");
      setFollowers(demoSellerAnalytics.followers);
      setFollowing(84);
      setStreams([{ id: "demo-stream", title: "Friday Night Vintage Pulls 🔥", status: "live", mode: "auction", current_bid: 2850, viewers: 247, created_at: new Date().toISOString() }]);
      return;
    }
    const [ord, list, revs, prof, fr, fg, str] = await Promise.all([
      readManagementRows((from, to) => supabase.from("orders").select(ORDER_MEMBER_COLUMNS as "*", { count: "exact" }).eq("seller_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to)),
      readManagementRows((from, to) => supabase.from("listings").select("*", { count: "exact" }).eq("seller_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to)),
      readManagementRows((from,to) => supabase.from("seller_reviews").select("*", { count: "exact" }).eq("seller_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to)),
      supabase.from("profiles").select("stripe_onboarding_status, pwe_enabled, pwe_max_order_value, pwe_price_usd, pwe_stamp_price_usd, payout_hold, late_shipment_count, visibility_penalty_until, selling_restricted_until").eq("id", user.id).maybeSingle(),
      supabase.from("follows").select("follower_id", { count: "exact", head: true }).eq("followee_id", user.id),
      supabase.from("follows").select("followee_id", { count: "exact", head: true }).eq("follower_id", user.id),
      readManagementRows((from,to) => supabase.from("live_streams").select(PUBLIC_LIVE_STREAM_COLUMNS as '*', { count: "exact" }).eq("seller_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from,to)),
    ]);
    // The buyer's name and street address arrive only for orders this seller may still ship or answer for.
    const addressedOrders = await attachOrderAddresses(supabase, (ord.data || []) as any[], { id: user.id });
    const ordersData = await attachSellerCommission(supabase, addressedOrders, user.id);
    // Resolve buyer usernames in one batch so we can show them on each order card
    const buyerIds = Array.from(new Set(ordersData.map((o: any) => o.buyer_id).filter(Boolean)));
    let buyerMap: Record<string, string> = {};
    if (buyerIds.length) {
      // Public usernames come from the privacy-safe projection; profiles rows of other members are not readable here.
      const { data: bp } = await supabase.rpc("public_profiles_by_ids", { _ids: buyerIds as string[] });
      buyerMap = Object.fromEntries(((bp as any[]) || []).map((p: any) => [p.id, p.username || ""]));
    }
    // A failed read keeps the orders already on screen; it never shows a seller an empty order list.
    setOrdersReadFailed(!!ord.error);
    if (ord.error) { console.error("seller orders could not be loaded", ord.error); toast.error(tx("Your orders could not be loaded right now. They are still saved; please try again."), { id: "seller-orders-failed" }); }
    else setOrders(ordersData.map((o: any) => ({ ...o, buyer_username: buyerMap[o.buyer_id] || o.buyer_username || "" })));
    setListings(list.data || []);
    setReviews(revs.data || []);
    const pp = prof.data as any;
    setPayoutStatus(pp?.stripe_onboarding_status || "not_started");
    // The payout account itself is the source of truth (test account in previews, real one when published).
    Promise.all([connectEnvironment(), connectStatus()]).then(([mode, acct]: [any, any]) => {
      if (acct) setPayoutStatus(acct.onboarding_status ?? (acct.charges_enabled && acct.payouts_enabled && acct.details_submitted ? "complete" : "incomplete"));
      else if (mode?.environment === "test") setPayoutStatus("not_started");
    }).catch(() => {});
    setSellerStanding({
      payout_hold: pp?.payout_hold ?? false,
      late_shipment_count: pp?.late_shipment_count ?? 0,
      visibility_penalty_until: pp?.visibility_penalty_until ?? null,
      selling_restricted_until: pp?.selling_restricted_until ?? null,
    });
    setPweSettings({
      enabled: pp?.pwe_enabled ?? true,
      max: Number(pp?.pwe_max_order_value ?? 20),
      price: Number(pp?.pwe_price_usd ?? 0.99),
      stamp: Number(pp?.pwe_stamp_price_usd ?? 0.78),
    });
    setFollowers(fr.count || 0);
    setFollowing(fg.count || 0);
    setStreams(str.data || []);
  }
  useEffect(() => { load(); }, [user, tutorial, inspection]);
  // Missed carrier scans for the authorized test shipment are caught up while it is on screen.

  // Realtime: refresh seller hub on any of this seller's order changes
  useRealtimeChannel(
    { name: `seller-orders-${user?.id ?? "anon"}`, enabled: !!user && !tutorial && !inspection },
    (ch) => ch.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "orders", filter: `seller_id=eq.${user?.id}` },
      () => load(),
    ),
  );

  async function markResolved(o: any) {
    refuseSellerInspectionWrite(inspection);
    const { data: changed, error } = await supabase.from("orders").update({
      payment_status: "resolved",
    }).eq("id", o.id).select("id");
    if (error) return toast.error(error.message);
    if (!changed?.length) return toast.error("Not saved. This order could not be updated.");
    void notifyActivity({ data: { event: "order_payment_resolved", orderId: o.id, variant: "store" } }).catch(() => {});
    toast.success("Marked resolved");
    load();
  }

  async function ship(o: any) {
    refuseSellerInspectionWrite(inspection);
    const tn = tracking[o.id];
    if (!tn) return toast.error("Add tracking number");
    if (!isPlausibleTracking(tn)) return toast.error("That doesn't look like a real tracking number. Copy it from your shipping label.");
    // A carrier is always saved: the one the seller chose, or the one the number itself names. Nothing is guessed.
    const found = resolveManualCarrier(tn, carrier[o.id]);
    if (!found.ok) return toast.error(found.message, { duration: 10000 });
    const c = found.carrier;
    const { data: shippedRows, error } = await supabase.from("orders").update({
      status: "shipped", tracking_number: tn, carrier: c, shipped_at: new Date().toISOString(),
    }).eq("id", o.id).select("id");
    if (error) return toast.error(error.message);
    if (!shippedRows?.length) return toast.error("Not saved. This order was not marked shipped.");
    // The buyer's "shipped" alert comes from the database when the status changes.
    // Delivery is confirmed only by the carrier, so subscribe this number to carrier updates.
    const reg = await registerOrderTracking({ data: { orderId: o.id } }).catch(() => ({ status: "provider_failed" as const }));
    if (reg.status === "registered") toast.success(found.source === "tracking_number_format" ? `Marked shipped with ${c}, recognised from the tracking number. Carrier delivery updates will arrive automatically.` : "Marked shipped. Carrier delivery updates will arrive automatically.");
    else if (reg.status === "carrier_needed") toast.warning("Marked shipped, but no carrier is saved. Choose the carrier and tap Mark as Shipped again.", { duration: 10000 });
    else if (reg.status === "unsupported_carrier") toast.warning("Marked shipped, but we can't follow this carrier automatically. Choose USPS, UPS, FedEx or DHL Express, or buy the label here, so delivery is confirmed and your payout can release.", { duration: 10000 });
    else if (reg.status === "test_mode") toast.warning("Marked shipped. Carrier tracking is still in test mode, so delivery updates won't arrive until live shipping is turned on.", { duration: 10000 });
    else toast.warning("Marked shipped, but carrier updates couldn't be turned on, so delivery won't confirm automatically yet. Tap Mark as Shipped again later or contact support.", { duration: 10000 });
    load();
  }

  /** What is known about the product in an order: its listing's kind, size and weight, and the method recorded at checkout. */
  const packItem = (o: any): PackItem => {
    const l = o.listing_id ? listingFacts[o.listing_id] : null;
    return {
      category: l?.category ?? null, department: l?.department ?? null, title: l?.title ?? o.title, gradingCompany: l?.product_details?.grading_company ?? null,
      bulkLot: !!l?.product_details?.bulk_lot, quantity: o.quantity, valueUsd: Math.max(0, Number(o.amount || 0) - Number(o.shipping_amount || 0)),
      weightOz: l?.weight_oz, lengthIn: l?.length_in, widthIn: l?.width_in, heightIn: l?.height_in,
      checkoutEnvelope: /\benvelope\b/i.test(String(o.shipping_settings_snapshot?.shipping_method ?? "")),
    };
  };
  /** The package for an order: the seller's pick, else what they confirmed before, else the suggestion from the product. Typed corrections win over filled-in values. */
  const packFor = (o: any, override?: LabelPackageKey) => {
    const item = packItem(o), seller = { enabled: pweSettings.enabled, maxValueUsd: pweSettings.max };
    const d = o.parcel_dims as Partial<Measure> | null;
    const confirmed = !override && !pkg[o.id] && Number(o.parcel_weight_oz) > 0 && d ? { weightOz: Number(o.parcel_weight_oz), lengthIn: d.lengthIn, widthIn: d.widthIn, heightIn: d.heightIn } : null;
    const suggested = recommendPackage(item, seller);
    const key = override ?? pkg[o.id] ?? (confirmed && suggested !== "envelope" ? "custom" : suggested);
    const base = packageMeasure(key, item, confirmed);
    const typed = override ? undefined : customDims[o.id];
    const num = (v: string | undefined, fallback: number | null) => (v !== undefined ? (Number(v) > 0 ? Number(v) : null) : fallback);
    const measure: Measure = { weightOz: num(typed?.weightOz, base.measure.weightOz), lengthIn: num(typed?.lengthIn, base.measure.lengthIn), widthIn: num(typed?.widthIn, base.measure.widthIn), heightIn: num(typed?.heightIn, base.measure.heightIn) };
    return { key, suggested, options: packagesFor(item, seller), base, measure, typed: !!typed };
  };

  async function fetchRates(o: any, pkgOverride?: LabelPackageKey) {
    refuseSellerInspectionWrite(inspection);
    setRateProblem((s) => ({ ...s, [o.id]: null }));
    const pk = packFor(o, pkgOverride);
    // A letter envelope has its own panel: it asks for the finished envelope's details, shows the real USPS
    // price and generates the prepaid postage. No tracked carrier rates apply to it.
    if (pk.key === "envelope") {
      setRates((s) => ({ ...s, [o.id]: [] }));
      setEnvelopeOpen((m) => ({ ...m, [o.id]: true }));
      return;
    }
    setEnvelopeOpen((m) => ({ ...m, [o.id]: false }));
    const missing = missingMeasures(pk.measure);
    if (missing.length) {
      setRates((s) => ({ ...s, [o.id]: [] }));
      setRateProblem((s) => ({ ...s, [o.id]: `Still needed before a price can be shown: ${missing.join(", ")}.` }));
      return;
    }

    setRatesLoading((s) => ({ ...s, [o.id]: true }));
    try {
      const res = await getShippoRates({
        data: { orderId: o.id, weightOz: pk.measure.weightOz!, lengthIn: pk.measure.lengthIn!, widthIn: pk.measure.widthIn!, heightIn: pk.measure.heightIn!, ...(returnAddr[o.id] ? { returnAddressId: returnAddr[o.id]! } : {}) },
      });
      if (res.protection) setProtectionInfo((s) => ({ ...s, [o.id]: { ...res.protection, addressVerified: !!res.addressVerified } }));
      setRates((s) => ({ ...s, [o.id]: res.rates }));
      setRecommended((s) => ({ ...s, [o.id]: res.recommendedRateId ?? null }));
      if (!res.rates.length) setRateProblem((s) => ({ ...s, [o.id]: "No carrier prices came back for this package. Check the weight, the size and both addresses, then try again." }));
    } catch (e: any) {
      const msg = e.message || "Failed to fetch rates";
      // What is missing stays on the order card, not only in a passing notice.
      setRateProblem((s) => ({ ...s, [o.id]: msg.includes("seller shipping address") ? "Add a return address above before generating a label." : msg }));
      if (msg.includes("seller shipping address")) {
        toast.error("Add your shipping address in your profile first", {
          action: { label: "Open profile", onClick: () => { window.location.href = "/profile"; } },
        });
      } else { toast.error(msg); }
    } finally {
      setRatesLoading((s) => ({ ...s, [o.id]: false }));
    }
  }

  /** The seller's own confirmation that a stamped envelope was handed to USPS. Nothing else marks an envelope mailed. */
  async function confirmEnvelopeMailed(o: any) {
    refuseSellerInspectionWrite(inspection);
    // The server records the mailing time, which starts the wait for the buyer's confirmation (or 14 problem-free days).
    const mailed = await markEnvelopeMailed({ data: { orderId: o.id } }).catch(() => ({ ok: false as const, unavailable: false as const, error: "Couldn't record this order as mailed. Please try again." }));
    if (mailed.ok) {
      toast.message("Recorded as mailed. The buyer has been told. Your earnings for this order release when the buyer marks it received, or after 14 days with no problem reported.", { duration: 9000 });
      setEnvelopeOpen((m) => ({ ...m, [o.id]: false }));
      load();
      return;
    }
    toast.error(mailed.unavailable ? "Mailing confirmation is not available right now. Nothing was changed." : mailed.error);
  }

  async function buyLabel(o: any, rateId: string) {
    refuseSellerInspectionWrite(inspection);
    if (rateId.startsWith("flat-")) {
      // Choosing the envelope only opens its instructions. The order is not shipped until the seller confirms mailing.
      setEnvelopeOpen((m) => ({ ...m, [o.id]: true }));
      return;
    }
    setBuyingLabel(o.id);
    setRateProblem((s) => ({ ...s, [o.id]: null }));
    try {
      const res = await buyShippoLabel({ data: { orderId: o.id, rateId, ...(returnAddr[o.id] ? { returnAddressId: returnAddr[o.id]! } : {}) } });
      if (res.labelUrl) setLabelUrls((s) => ({ ...s, [o.id]: res.labelUrl }));
      toast.success("Label generated. Print it, attach it and scan the package. The order shows as shipped once the carrier scans it.");
      load();
    } catch (e: any) {
      setRateProblem((s) => ({ ...s, [o.id]: e.message || "The label could not be generated. Nothing was bought." }));
      toast.error(e.message || "Failed to buy label");
    } finally { setBuyingLabel(null); }
  }

  async function savePweSettings() {
    refuseSellerInspectionWrite(inspection);
    if (!user) return;
    setSavingPwe(true);
    const { error } = await supabase.from("profiles").update({
      pwe_enabled: pweSettings.enabled,
      pwe_max_order_value: pweSettings.max,
      pwe_price_usd: pweSettings.price,
      pwe_stamp_price_usd: pweSettings.stamp,
    }).eq("id", user.id);
    setSavingPwe(false);
    if (error) return toast.error(error.message);
    toast.success("Shipping settings saved");
  }

  const [sellerTasks, setSellerTasks] = useState<Record<string, number | null | undefined>>({});
  // Derived counts
  const counts = useMemo(() => {
    const o = orders;
    return {
      // An order needs shipping only once its payment is confirmed; an unpaid one waits under Awaiting Payment.
      awaiting: o.filter((x) => orderTabOf(x) === "awaiting").length,
      to_ship: o.filter((x) => orderTabOf(x, isPickup(x)) === "to_ship").length,
      pickup: o.filter((x) => isPickup(x) && !pickups[x.id]?.pickedUpAt && x.status !== "cancelled" && x.payment_status === "paid").length,
      shipped: o.filter((x) => x.status === "shipped").length,
      delivered: o.filter((x) => x.status === "delivered").length,
      failed: o.filter((x) => ["failed", "chargeback"].includes(x.payment_status)).length,
      refunds: o.filter((x) => x.payment_status === "refunded").length,
      cancelled: o.filter((x) => x.status === "cancelled").length,
      active: listings.filter((l) => (l.auction_status || "active") === "active").length,
      draft: listings.filter((l) => l.auction_status === "draft").length,
      scheduled: listings.filter((l) => l.auction_status === "scheduled").length,
      sold: listings.filter((l) => l.auction_status === "sold" || l.auction_status === "ended").length,
      upcoming: streams.filter((s) => s.status === "scheduled").length,
      history: streams.filter((s) => s.status === "ended").length,
    };
  }, [orders, listings, streams, pickups]);

  // Rolling 7-day window for KPI tiles. Tiles "reset" weekly but full
  // history is still available inside the drill-down modal.
  const totals = useMemo(() => {
    const cutoff = Date.now() - 7 * 86400000;
    const recent = orders.filter((o) => {
      const t = o.created_at ? new Date(o.created_at).getTime() : 0;
      return t >= cutoff;
    });
    // One definition for every figure (sellerSalesSummary): gross paid sales keep refunded sales for the record,
    // net sales take refunds off, and fees and earnings count only sales that still stand. Unpaid orders are in none.
    const sum = sellerSalesSummary(recent, COMMISSION);
    const cancelled = recent.filter((o) => o.status === "cancelled").reduce((s, o) => s + Number(o.amount || 0), 0);
    return { gross: sum.grossPaid, commission: sum.fees, net: sum.earnings, pending: sum.pending, refund: sum.refunds, netSales: sum.netSales, cancelled };
  }, [orders]);

  // What is saved about each product waiting to ship (kind, size, weight), so its packaging is filled in for the seller.
  useEffect(() => {
    const ids = Array.from(new Set(orders.filter((o) => o.listing_id && o.payment_status === "paid" && !hasShippingLabel(o) && o.status !== "cancelled").map((o) => o.listing_id as string))).filter((id) => !listingFacts[id]).slice(0, 100);
    if (ids.length === 0) return;
    let live = true;
    supabase.from("listings").select("id,category,department,title,weight_oz,length_in,width_in,height_in,product_details").in("id", ids).then(({ data }) => {
      if (!live) return;
      setListingFacts((m) => { const next = { ...m }; for (const id of ids) next[id] = { id }; for (const l of (data ?? []) as any[]) next[l.id] = l; return next; });
    });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);

  useEffect(() => {
    const ids = orders.filter((o) => !hasShippingLabel(o)).map((o) => o.id as string);
    if (ids.length === 0) return;
    let live = true;
    const readPrinted = async () => {
      const printed: string[] = [];
      for (let i = 0; i < ids.length; i += 100) printed.push(...await loadEnvelopePrinted({ data: { orderIds: ids.slice(i, i + 100) } }));
      return printed;
    };
    readPrinted().then((printed) => {
      if (!live) return;
      const has = new Set(printed);
      setEnvelopePrinted((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, has.has(id)])) }));
    }).catch(() => undefined);
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);

  useEffect(() => {
    const ids = orders.filter((o) => hasShippingLabel(o) && o.payment_status === "paid").map((o) => o.id as string).slice(0, 500);
    if (ids.length === 0 || inspection || tutorial) return;
    let live = true;
    (async () => {
      const opened: string[] = [];
      for (let i = 0; i < ids.length; i += 100) opened.push(...await loadLabelOpened({ data: { orderIds: ids.slice(i, i + 100) } }));
      if (live) setLabelOpened((m) => ({ ...m, ...Object.fromEntries(opened.map((id) => [id, true])) }));
    })().catch(() => undefined);
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);

  useEffect(() => {
    const ids = orders.filter((o) => o.payment_status === "paid" && (o.status === "pending" || o.status === "shipped")).map((o) => o.id as string).slice(0, 300);
    if (!user || ids.length === 0 || inspection || tutorial) { setCancelRequests({}); return; }
    let live = true;
    (async () => {
      const found: Record<string, "pending" | "escalated"> = {};
      for (let i = 0; i < ids.length; i += 100) {
        const { data } = await supabase.from("order_cancellations").select("order_id,status,requested_by").in("order_id", ids.slice(i, i + 100)).in("status", ["pending", "escalated"]);
        for (const r of (data ?? []) as { order_id: string; status: "pending" | "escalated"; requested_by: string | null }[]) if (r.requested_by !== user.id) found[r.order_id] = r.status;
      }
      if (live) setCancelRequests(found);
    })().catch(() => undefined);
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);

  // A label panel opened before the product's details arrived is priced again with them, so the suggested package and its price always agree.
  useEffect(() => {
    for (const o of orders) if (labelOpen[o.id] && !pkg[o.id] && !customDims[o.id] && !hasShippingLabel(o) && o.listing_id && listingFacts[o.listing_id]) void fetchRates(o);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingFacts]);

  // Load buyer usernames/names for the KPI drill-down modal
  useEffect(() => {
    const ids = Array.from(new Set(orders.map((o) => o.buyer_id).filter(Boolean)));
    if (ids.length === 0) return;
    supabase.from("profiles").select("id,username,full_name").in("id", ids).then(({ data }) => {
      const m: Record<string, { u: string; n: string }> = {};
      (data ?? []).forEach((p: any) => { m[p.id] = { u: p.username || "buyer", n: p.full_name || "" }; });
      setBuyerMap(m);
    });
  }, [orders]);

  const reviewStats = useMemo(() => {
    if (!reviews.length) return { count: 0, avg: 0, ship: 0 };
    const avg = reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviews.length;
    const ship = reviews.reduce((s, r) => s + Number(r.shipping_rating || 0), 0) / reviews.length;
    return { count: reviews.length, avg, ship };
  }, [reviews]);

  function Stars({ n, size = 12 }: { n: number; size?: number }) {
    return (
      <span className="inline-flex">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star key={i} style={{ width: size, height: size }} className={i <= Math.round(n) ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"} />
        ))}
      </span>
    );
  }

  if (!user) return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">Seller Hub</h1>
        <p className="mt-2 text-sm text-muted-foreground">Sign in to manage your seller account.</p>
        <Link to="/auth" search={{ returnTo: "/store" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Sign In</Link>
      </div>
    </AppShell>
  );

  // Filtered orders by sub-tab
  const tabOrders = orders.filter((o) =>
    showFilter ? o.stream_id === showFilter :
    ordersTab === "all" ? true :
    ordersTab === "pickup" ? isPickup(o) && !pickups[o.id]?.pickedUpAt && o.status !== "cancelled" && o.payment_status === "paid" :
    ordersTab === "awaiting" || ordersTab === "to_ship" ? orderTabOf(o, isPickup(o)) === ordersTab :
    ordersTab === "shipped" ? o.status === "shipped" :
    ordersTab === "delivered" ? o.status === "delivered" :
    ordersTab === "cancelled" ? o.status === "cancelled" && o.payment_status !== "refunded" :
    ordersTab === "refunded" ? o.payment_status === "refunded" :
    ["failed", "chargeback"].includes(o.payment_status)
  );
  // Search and sort inside the open tab: item, order number, tracking, buyer username or name.
  const filteredOrders = sortOrders(tabOrders.filter((o) => orderFromSource(o, orderSourceFilter) && orderMatchesSearch(o, orderQuery, [buyerMap[o.buyer_id]?.u, buyerMap[o.buyer_id]?.n, typeof o.buyer_username === "string" ? o.buyer_username : null, o.ship_name, pickupCards.map[o.id]?.counterpart, o.carrier])), orderSort);

  const tabListings = listings.filter((l) => {
    const s = l.auction_status || "active";
    if (listingsTab === "active") return s === "active";
    if (listingsTab === "draft") return s === "draft";
    if (listingsTab === "scheduled") return s === "scheduled";
    return s === "sold" || s === "ended";
  });
  const filteredListings = sortOrders(tabListings.filter((l) => orderMatchesSearch({ id: l.id, title: l.title, sku: l.sku ?? l.barcode ?? null }, listingQuery, [l.category, l.set_name])).map((l) => ({ ...l, amount: l.buy_now_price ?? l.price ?? l.current_bid ?? l.starting_bid ?? 0 })), listingSort);

  const filteredStreams = streams.filter((s) =>
    liveTab === "upcoming" ? s.status === "scheduled" :
    liveTab === "history" ? s.status === "ended" :
    true
  );

  return (
    <AppShell>
      <div className="px-4 py-4 pb-24" style={{ "--primary": "oklch(0.82 0.13 85)", "--primary-foreground": "oklch(0.18 0.01 85)" } as React.CSSProperties}>
        {inspection && <aside className="border-b border-primary/40 bg-card p-4" aria-label="Owner preview notice"><h1 className="font-bold text-primary">Owner Preview Mode — Read-Only</h1><p className="mt-1 text-sm">Team Testing only. Actual Seller Hub screens, your own records and the single authorized test shipment. No seller privileges, approval changes, financial transactions or new shipping labels. @timmy013120 remains the separate workflow test seller.</p><Link data-inspection-safe to="/admin" className="mt-2 inline-block text-sm underline">Return to Owner dashboard</Link></aside>}
        <LiveNowPill />
        {/* Header */}
        <div className="pb-hero mb-3 flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between sm:gap-3 sm:p-5">
          <div>
            <PageTitle icon={HeroIcon} tone="primary" title={<>Seller Hub</>} subtitle={<>Manage listings, orders, live streams, shipping & payouts</>} />
            <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
              <span><span className="font-bold text-foreground">{inspection ? "—" : followers}</span> followers</span>
              <span><span className="font-bold text-foreground">{inspection ? "—" : following}</span> following</span>
            </div>
          </div>
          <div className="flex flex-row flex-wrap items-center gap-1.5 whitespace-nowrap sm:flex-col sm:items-end">
            <Link to="/sell" className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">+ New Listing</Link>
            {!inspection && <StaffPortalSwitch />}
              <button data-inspection-safe onClick={() => setSection("analytics")} className="rounded-lg bg-muted px-3 py-1.5 text-[11px] font-bold">Analytics</button>
            <button data-inspection-safe onClick={() => setSection("shipping")} className="rounded-lg bg-muted px-3 py-1.5 text-[11px] font-bold">Shipping setup</button>
          </div>
        </div>

        {!tutorial && !inspection && <SellerActionCenter onCounts={setSellerTasks} sellerId={user?.id} orders={orders} isPickup={isPickup} pickedUp={(o) => !!pickups[o.id]?.pickedUpAt} restrictions={[sellerStanding.payout_hold, sellerStanding.visibility_penalty_until && new Date(sellerStanding.visibility_penalty_until) > new Date(), sellerStanding.selling_restricted_until && new Date(sellerStanding.selling_restricted_until) > new Date()].filter(Boolean).length}
          onOpen={(t) => { void navigate({ to: "/store/manage/$section", params: { section: t.section }, search: { ...(t.tab ? { tab: t.tab } : {}) } }); window.scrollTo({ top: 0 }); }} />}
        {/* Section nav — a compact selector on phones and persistent sidebar on desktop */}
        <div className="lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
          <SellerPhoneNav active={phoneMore ? "more" : (["overview", "orders", "listings", "live", "payouts"] as string[]).includes(section) ? (section as SellerPhoneTab) : "more"} ordersCount={counts.to_ship}
            onPick={(t) => { if (t === "more") { setPhoneMore((v) => !v); return; } setPhoneMore(false); setSection(t); window.scrollTo({ top: 0 }); }} />
          <nav aria-label="More Seller Hub sections" data-testid="seller-hub-phone-nav" hidden={!phoneMore} className={`-mx-4 mb-4 gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden ${phoneMore ? "flex flex-wrap" : ""}`}>
            {SECTIONS.filter((s) => !["overview", "orders", "listings", "live", "payouts"].includes(s.k)).map(s => { const Icon = s.icon; const n = sellerTasks[s.k]; return <button data-inspection-safe key={s.k} aria-current={section === s.k ? 'page' : undefined} onClick={() => { setSection(s.k); setPhoneMore(false); }} className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold ${section === s.k ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground ring-1 ring-border'}`}><Icon className="size-4 shrink-0" />{s.label}<CountBadge count={n} /></button>; })}
          </nav>
          <nav aria-label="Seller Hub sections" className="mb-4 hidden shrink-0 space-y-1 self-start rounded-2xl border border-border bg-card/70 p-2 lg:sticky lg:top-4 lg:block">
            {SECTIONS.map(s => { const Icon = s.icon; return <button data-inspection-safe key={s.k} aria-current={section === s.k ? 'page' : undefined} onClick={() => setSection(s.k)} className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-xs font-bold ${section === s.k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{s.label}</span><CountBadge count={sellerTasks[s.k]} testId="seller-hub-orders-count" /></button>; })}
          </nav>
          <div className="min-w-0 pb-6">
        {section === "overview" && <>
        {/* 1 · Needs Your Attention, then account restrictions */}

        {(sellerStanding.payout_hold || (sellerStanding.visibility_penalty_until && new Date(sellerStanding.visibility_penalty_until) > new Date()) || (sellerStanding.selling_restricted_until && new Date(sellerStanding.selling_restricted_until) > new Date())) && (
          <div id="seller-standing" className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3">
            <p className="text-sm font-bold text-red-400">⚠️ Seller standing alert</p>
            <ul className="mt-1 space-y-0.5 text-[11px] text-red-200/90">
              {sellerStanding.payout_hold && <li>• Payouts are temporarily on hold for unshipped orders. Ship or refund pending items to restore.</li>}
              {sellerStanding.visibility_penalty_until && new Date(sellerStanding.visibility_penalty_until) > new Date() && (
                <li>• Storefront visibility reduced until {new Date(sellerStanding.visibility_penalty_until).toLocaleDateString()} due to repeated late shipments.</li>
              )}
              {sellerStanding.selling_restricted_until && new Date(sellerStanding.selling_restricted_until) > new Date() && (
                <li>• Selling temporarily restricted until {new Date(sellerStanding.selling_restricted_until).toLocaleDateString()}.</li>
              )}
              {(sellerStanding.late_shipment_count ?? 0) > 0 && <li>• Late shipments on record: {sellerStanding.late_shipment_count}</li>}
            </ul>
          </div>
        )}
        <section aria-labelledby="seller-quick-title" data-testid="seller-quick-actions" className="pb-panel mb-4 p-4">
          <h2 id="seller-quick-title" className="mb-3 text-sm font-bold text-primary">Quick Access</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Link to="/sell" className="min-h-11 rounded-xl bg-primary p-3 text-center text-xs font-bold text-primary-foreground">Create Listing</Link>
            <Link to="/sell" className="min-h-11 rounded-xl bg-muted p-3 text-center text-xs font-bold">Go Live</Link>
            {([['orders','Manage Orders'],['offers','Offers'],['shipping','Shipping'],['payouts','Withdraw Funds'],['listings','Inventory'],['analytics','Analytics'],['mystore','My Store']] as const).map(([key,label]) => <Link key={key} to="/store/manage/$section" params={{ section: key }} className="min-h-11 rounded-xl bg-muted p-3 text-center text-xs font-bold">{label}</Link>)}
          </div>
        </section>
        {!tutorial && !inspection && <SellerUniversalSearch userId={user.id} orders={orders} listings={listings} streams={streams} />}
        <SellerManagementOverview />
        </>}


        {section !== 'overview' && <Link to="/store" className="mb-4 inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold">← Back to Seller Hub</Link>}
        {section !== 'overview' && <h1 className="mb-4 text-lg font-bold text-primary">{SELLER_MANAGEMENT.find(s => s.key === section)?.title ?? SECTIONS.find(s => s.k === section)?.label}</h1>}
        {ordersReadFailed && <p role="alert" className="pb-panel mb-3 p-3 text-sm text-destructive">Your orders could not be loaded. <button onClick={() => void load()} className="underline">Try again</button></p>}
        {section === 'business' && <>        {/* 4 · Sales Performance */}
        {/* Top KPIs — rolling 7-day totals; click any tile for full history */}
        <div className="mb-1 flex items-center justify-between px-1">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Last 7 days</p>
          <p className="text-[10px] text-muted-foreground">Tap any tile for full history</p>
        </div>
        <div className="mb-4 grid grid-cols-3 gap-2 pb-panel p-3 sm:grid-cols-6">
          <KpiCard label="Gross paid sales" value={`$${totals.gross.toFixed(2)}`} onClick={() => setKpiOpen("gross")} />
          <KpiCard label="Refunds" value={`-$${totals.refund.toFixed(2)}`} tone="amber" onClick={() => setKpiOpen("refund")} />
          <KpiCard label="Net sales" value={`$${totals.netSales.toFixed(2)}`} onClick={() => setKpiOpen("gross")} />
          <KpiCard label="Fees" value={`-$${totals.commission.toFixed(2)}`} tone="destructive" onClick={() => setKpiOpen("fees")} />
          <KpiCard label="Net earnings" value={`$${totals.net.toFixed(2)}`} tone="primary" onClick={() => setKpiOpen("net")} />
          <KpiCard label="Pending earnings" value={`$${totals.pending.toFixed(2)}`} onClick={() => setKpiOpen("pending")} />
        </div>

</>}
        {section === 'activity' && <>        {/* 5 · Recent Activity: the seller's own latest order events, each from its own recorded time */}
        {!tutorial && !inspection && (() => {
          const events = orders.flatMap((o: any) => [
            o.delivered_at ? { at: o.delivered_at, text: "Delivered", o } : null,
            o.shipped_at ? { at: o.shipped_at, text: o.envelope_mailed_at ? "Mailed (no tracking)" : "Shipped", o } : null,
            o.paid_at && o.payment_status === "paid" ? { at: o.paid_at, text: "Paid", o } : null,
            o.refunded_at ? { at: o.refunded_at, text: "Refunded", o } : null,
          ].filter(Boolean) as { at: string; text: string; o: any }[]).sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 6);
          return (
            <section aria-labelledby="recent-activity-title" data-testid="seller-recent-activity" className="pb-panel mb-4 p-3">
              <h2 id="recent-activity-title" className="mb-2 text-sm font-bold text-primary">Recent Activity</h2>
              {events.length === 0 ? <p className="text-xs text-muted-foreground">No order activity yet.</p> : (
                <ul className="divide-y divide-border/60">
                  {events.map((e, i) => (
                    <li key={`${e.o.id}-${e.text}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-1.5 text-xs">
                      <Link to="/store/manage/$section" params={{ section: "orders" }} search={{ order: e.o.id, q: e.o.order_number ?? e.o.id }} className="min-w-0 truncate underline-offset-2 hover:underline"><span className="font-bold">{e.text}</span> · {e.o.stream_id ? winDisplayTitle(e.o.title) : e.o.title}</Link>
                      <span className="shrink-0 text-muted-foreground">{new Date(e.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })()}
</>}
        {section === 'performance' && <SellerPerformanceDetails orders={orders} reviews={reviews} />}
        {section === 'disputes' && <div className="pb-panel p-4"><p className="text-sm">Cases and returns stay in the existing dispute center, with their original records.</p><Link to="/disputes" className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground">Open Disputes & Returns</Link></div>}
        {section === "mystore" && (inspection ? <OwnerInspectionCustomization /> : <div className="space-y-4">{!tutorial && <OwnerStoreSharing profile={profile} />}<div className="pb-panel p-4"><h2 className="font-bold text-primary">My Store</h2><p className="mt-1 text-sm text-muted-foreground">Manage your public identity, photographic wallpaper, logo, banner, collections and shopper preview independently from your personal profile.</p><div className="mt-3 flex flex-wrap gap-2"><Link to="/store-editor" className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Customize Store</Link>{profile?.username && <Link to="/seller/$username" params={{ username: profile.username }} className="rounded-lg bg-muted px-4 py-2 text-xs font-bold">View public storefront</Link>}</div></div></div>)}

        {/* LISTINGS */}
        {section === "listings" && (
          <>
            <SubTabs
              value={listingsTab}
              onChange={setListingsTab}
              tabs={[
                { k: "active", l: "Active", n: counts.active },
                { k: "draft", l: "Drafts", n: counts.draft },
                { k: "scheduled", l: "Scheduled", n: counts.scheduled },
                { k: "sold", l: "Sold Out", n: counts.sold },
              ]}
            />
            <ListControls search={listingQuery} onSearch={setListingQuery} searchPlaceholder="Search item, SKU or category"
              sorts={ORDER_SORTS.map((v) => ({ value: v, label: ORDER_SORT_LABEL[v] }))} sort={listingSort} onSort={setListingSort}
              shown={filteredListings.length} total={tabListings.length} noun={tabListings.length === 1 ? "listing" : "listings"} canClear={!!listingQuery || listingSort !== "newest"} onClear={() => { setListingQuery(""); setListingSort("newest"); }} />
            {filteredListings.length === 0 && (
              <div className="pb-panel p-6 text-center">
                <StoreIcon className="mx-auto h-8 w-8 text-muted-foreground" />
                <p className="mt-2 text-sm font-semibold">Nothing here</p>
                <Link to="/sell" className="mt-3 inline-block rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Create a listing</Link>
              </div>
            )}
            <ManagementPagination page={managementPage(filteredListings, recordPage).current} pages={managementPage(filteredListings, recordPage).pages} onPage={setRecordPage} />
            <div className="space-y-3">
              {managementPage(filteredListings, recordPage).rows.map((l) => {
                const display = getListingPriceDisplay(l);
                const saleLabel = display.kind === "offer" ? "Make Offer" : l.is_auction ? `Auction · ${display.label}` : `Buy Now · ${display.label}`;
                return (
                  <Link key={l.id} to="/market/$id" params={{ id: l.id }} className="flex items-start gap-3 pb-panel p-3">
                    {l.image_url && <StorageImage loading="lazy" decoding="async" src={l.image_url} alt={l.title} className="h-16 w-16 rounded-lg object-cover" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{l.title}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {saleLabel}
                        {l.shipping_price ? ` · +$${Number(l.shipping_price).toFixed(2)} ship` : ""}
                      </p>
                      <p className="text-[10px] capitalize text-muted-foreground">{l.auction_status || "active"}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </>
        )}

        {/* ORDERS */}
        {(section === "orders" || section === "pickup") && (inspection ? <OwnerInspectionShipment /> : (
          <>
            {showFilter && <div className="mb-3 space-y-3">
              <ShowSummaryCard streamId={showFilter} />
              <div className="pb-panel flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <p className="font-semibold">Showing only the orders from the show you just ended ({filteredOrders.length}).</p>
                <button type="button" onClick={() => { setShowFilter(null); const url = new URL(window.location.href); url.searchParams.delete("show"); window.history.replaceState(null, "", url.toString()); }} className="rounded-lg border border-border px-3 py-1.5 text-xs font-bold">Show all orders</button>
              </div>
            </div>}
            {!showFilter && <SubTabs
              value={ordersTab}
              onChange={setOrdersTab}
              tabs={[
                { k: "awaiting", l: "Awaiting Payment", n: counts.awaiting },
                { k: "to_ship", l: "Needs Shipping", n: counts.to_ship },
                { k: "pickup", l: "Local Pickup", n: counts.pickup },
                { k: "shipped", l: "Shipped", n: counts.shipped },
                { k: "delivered", l: "Delivered", n: counts.delivered },
                { k: "cancelled", l: "Cancelled or Expired", n: orders.filter((x) => x.status === "cancelled" && x.payment_status !== "refunded").length },
                { k: "refunded", l: "Refunded", n: counts.refunds },
                { k: "failed", l: "Failed", n: counts.failed },
              ]}
            />}
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Order source">
              {(["all", "marketplace", "live", "pb_store", "trade", "bazaar"] as const).map((v) => (
                <button key={v} type="button" role="tab" aria-selected={orderSourceFilter === v} data-testid={`seller-order-source-${v}`} onClick={() => setOrderSourceFilter(v)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${orderSourceFilter === v ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{ORDER_SOURCE_LABEL[v]}</button>
              ))}
            </div>
            {(orderSourceFilter === "trade" || orderSourceFilter === "bazaar") && user ? <OtherSourceOrders userId={user.id} source={orderSourceFilter} role="seller" /> : <>
            <ListControls search={orderQuery} onSearch={setOrderQuery} searchPlaceholder="Search item, order number, buyer or tracking"
              sorts={ORDER_SORTS.map((v) => ({ value: v, label: ORDER_SORT_LABEL[v] }))} sort={orderSort} onSort={setOrderSort}
              shown={filteredOrders.length} total={tabOrders.length} noun={tabOrders.length === 1 ? "order" : "orders"} canClear={!!orderQuery || orderSort !== "newest"} onClear={() => { setOrderQuery(""); setOrderSort("newest"); }} />
            {!showFilter && ordersTab === "to_ship" && <SmartBundlesPanel orders={orders} isPickup={isPickup} buyerName={(id) => buyerMap[id]?.n || (buyerMap[id]?.u ? `@${buyerMap[id]?.u}` : "Buyer")} onOpenOrder={(orderId) => { const o = orders.find((x) => x.id === orderId); setOrderQuery(o?.order_number || orderId); }} />}
            {!showFilter && ordersTab === "to_ship" && <BatchLabelPrinter orders={filteredOrders} />}
            {filteredOrders.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">Nothing here</p>}
            <ManagementPagination page={managementPage(filteredOrders, recordPage).current} pages={managementPage(filteredOrders, recordPage).pages} onPage={setRecordPage} />
            <SellerBulkOrders orders={filteredOrders} />
            <div className="space-y-3">
              {managementPage(filteredOrders, recordPage).rows.map((o) => {
                const amount = Number(o.amount || 0);
                // Same stored figures as Sales & Wallet: commission and card processing both come off.
                const money = sellerOrderMoney(o, COMMISSION);
                const shipping = sellerShippingActions(o, { pickup: isPickup(o), postagePrinted: !!envelopePrinted[o.id], labelUrl: labelUrls[o.id] });
                return (
                  <div id={`seller-order-${o.id}`} key={o.id} className="pb-panel p-3">
                    <div className="flex items-start gap-3">
                      {o.item_image_url ? <StorageImage loading="lazy" decoding="async" src={recordMediaReference("order",o.id,"item_image_url")} alt="" className="h-16 w-16 shrink-0 rounded-lg bg-muted object-cover" /> : <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-muted"><Package className="h-6 w-6 text-muted-foreground" /></span>}
                      <div className="min-w-0 flex-1">
                        <span className="mb-1 mr-1 inline-block rounded-md bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground" data-testid="order-source">{ORDER_SOURCE_LABEL[orderSource(o)]}</span>
                        {o.order_number && (
                          <span className="mb-1 inline-block rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-bold text-primary" title="Order number">
                            {o.order_number}
                          </span>
                        )}
                        <p className="truncate text-sm font-bold">
                          {o.auction_number && o.stream_id && (
                            <span className="mr-1 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold text-primary">#{o.auction_number}</span>
                          )}
                          {o.stream_id ? winDisplayTitle(o.title, streams.find((x) => x.id === o.stream_id)?.title) : o.title}
                        </p>
                        <p className="text-xs font-semibold text-primary">${amount.toFixed(2)}</p>
                        {orderIsRealizedSale(o)
                          ? <p className="text-[10px] text-muted-foreground" data-testid="order-card-money">Commission ${money.commission.toFixed(2)}{money.processing > 0 ? ` · Card processing $${money.processing.toFixed(2)}` : ""} · Net <span className="font-bold text-primary">${money.net.toFixed(2)}</span></p>
                          : <p className="text-[10px] text-muted-foreground" data-testid="order-card-unpaid">Not paid yet — nothing earned. If the buyer pays: commission about ${money.commission.toFixed(2)}, you would keep about ${money.net.toFixed(2)}.</p>}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <OrderStatusPill order={o} viewer="seller" pickup={isPickup(o)} />
                      </div>
                    </div>
                    {cancelRequests[o.id] && (
                      <div role="status" data-testid="order-cancel-request" className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[11px]">
                        <p className="min-w-0"><span className="font-bold">The buyer asked to cancel this order.</span> {cancelRequests[o.id] === "escalated" ? "It is with PullBid Live staff for a decision." : "Answer it before you buy postage or ship."}</p>
                        <button type="button" onClick={() => setCancelOrder(o)} className="min-h-9 shrink-0 rounded-lg bg-primary px-3 text-[11px] font-bold text-primary-foreground">Review request</button>
                      </div>
                    )}
                    {!isPickup(o) && <ShippingStages order={o} preparing={!!labelOpen[o.id]} postagePrinted={!!envelopePrinted[o.id]} labelOpened={!!labelOpened[o.id]} />}
                    {shipping.canGenerate && !labelOpen[o.id] && (
                      <button type="button" data-testid="generate-label" onClick={() => { setExpandedSellerOrders((p) => ({ ...p, [o.id]: true })); setLabelOpen((m) => ({ ...m, [o.id]: true })); if (!rates[o.id]?.length) void fetchRates(o); }}
                        className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-bold text-primary-foreground"><Box className="h-4 w-4" /> Generate Shipping Label</button>
                    )}
                    {shipping.labelReady && !shipping.canMail && (
                      <div data-testid="label-ready" className="mt-2 rounded-lg border border-primary/40 bg-primary/5 p-2">
                        <LabelActions orderId={o.id} />
                        <p className="mt-1 text-[10px] text-muted-foreground">The label is already paid for. Printing or downloading it again never buys postage again.</p>
                      </div>
                    )}
                    {!shipping.labelReady && labelReprints.has(o.id) && (
                      <div data-testid="label-reprint-authorized" className="mt-2 rounded-lg border border-primary/40 bg-primary/5 p-2">
                        <LabelActions orderId={o.id} />
                        <p className="mt-1 text-[10px] text-muted-foreground">PullBid Live authorized one reprint of this label. It opens once and the authorization ends after 30 minutes. It never buys postage again.</p>
                      </div>
                    )}
                    {/* Envelope postage already printed: the label and the mailing confirmation stay on the order itself, so nothing has to be chosen again. */}
                    {shipping.canMail && (
                      <EnvelopeMailing order={o} labelLocked={!shipping.labelReady} returnAddressId={returnAddr[o.id] ?? null} onConfirmMailed={() => confirmEnvelopeMailed(o)} onUseTracked={() => undefined}
                        onPostage={(printed) => setEnvelopePrinted((m) => ({ ...m, [o.id]: printed }))} />
                    )}
                    {shipping.canScan && <button type="button" data-testid="scan-package" onClick={() => setPackageScanner({ orderId: o.id, captureMode: o.tracking_number ? "tracked" : "untracked" })}
                      className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground"><ScanLine className="h-4 w-4" /> {tx("Scan Package")}</button>}
                    <button type="button" aria-expanded={expandedSellerOrders[o.id] ?? focusOrder === o.id} onClick={() => setExpandedSellerOrders(p => ({...p,[o.id]: !(p[o.id] ?? focusOrder === o.id)}))} className="mt-2 flex min-h-11 w-full items-center justify-center rounded-lg border border-border text-xs font-semibold">{(expandedSellerOrders[o.id] ?? focusOrder === o.id) ? 'Hide order details' : 'Order details & fulfillment'}</button>
                    {(expandedSellerOrders[o.id] ?? focusOrder === o.id) && <>
                    {isPickup(o) && <OrderProgress order={o} pickup />}
                    {liveBuyerService(o.delivery_choice) && <p data-testid="order-buyer-service" className="mt-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">🚀 Buyer paid for {liveBuyerService(o.delivery_choice)!.carrier} {liveBuyerService(o.delivery_choice)!.service} — the label must be this service</p>}
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Buyer: <span className="font-semibold text-foreground">{(pickupCards.map[o.id]?.counterpart || o.buyer_username || buyerMap[o.buyer_id]?.u) ? `@${pickupCards.map[o.id]?.counterpart || o.buyer_username || buyerMap[o.buyer_id]?.u}` : "Buyer (no public username)"}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">{isPickup(o) ? "Local Pickup — no shipping. Meet at your pickup place at the agreed time." : <>Ship to: {orderAddressOpenToSeller(o) && o.ship_address ? [o.ship_name, o.ship_address, [o.ship_city, o.ship_state, o.ship_zip].filter((x) => x && x !== "null").join(" ")].filter((x) => x && x !== "null").join(", ") : sellerAddressNote(o)}</>}</p>
                    <p data-testid="seller-order-times" className="text-[11px] text-muted-foreground">Ordered {orderWhen(o.created_at)}{orderWasPaid(o) && o.paid_at ? ` · Paid ${orderWhen(o.paid_at)}` : orderWasPaid(o) ? "" : " · Not paid"}</p>
                    {o.is_giveaway && (
                      <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-bold text-fuchsia-300">
                        🎁 Giveaway shipment · host pays shipping
                      </p>
                    )}
                    {o.tracking_number && <p className="text-[11px] text-primary">Tracking: {o.tracking_number}{o.carrier && ` · ${o.carrier}`}</p>}
                    {o.tracking_number && <OrderTrackingHistory orderId={o.id} />}
                    {labelRefundable(o) && !sellerLabelAccessProblem(o) && (
                      <button
                        onClick={async () => {
                          if (!confirm("Refund this unused label? You'll need to buy a new one to ship.")) return;
                          try { const r = await refundShippoLabel({ data: { orderId: o.id } }); toast.success(`Refund ${r.status.toLowerCase()}`); load(); }
                          catch (e: any) { toast.error(e.message || "Refund failed"); }
                        }}
                        className="ml-2 mt-2 inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-[11px] font-bold"
                      >
                        ↩️ Refund unused label
                      </button>
                    )}
                    {o.label_refund_status && <p className="text-[11px] text-muted-foreground">Label refund: {String(o.label_refund_status).toLowerCase()}</p>}
                    {o.signature_required && <p className="text-[11px] text-muted-foreground">✍️ Signature required{o.shipment_insured_cents ? ` · insured $${(o.shipment_insured_cents / 100).toFixed(2)}` : ""}</p>}

                    {shipping.canPrepare && o.shipping_due_at && (() => {
                      const dueMs = new Date(o.shipping_due_at).getTime() - Date.now();
                      const hrs = Math.round(dueMs / 3_600_000);
                      if (o.is_late_shipment || dueMs < 0) {
                        return (
                          <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-400">
                            ⚠️ Late · was due {new Date(o.shipping_due_at).toLocaleDateString()}
                            {o.payout_held && " · payout on hold"}
                          </p>
                        );
                      }
                      return (
                        <p className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${hrs <= 24 ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/10 text-emerald-400"}`}>
                          📦 Ship by {new Date(o.shipping_due_at).toLocaleDateString()}
                          {hrs > 0 ? ` · ${hrs}h left` : ""}
                        </p>
                      );
                    })()}

                    {pickupCards.map[o.id] ? <ContinuePickup p={pickupCards.map[o.id]!} from="store" focus={focusOrder === o.id} onChanged={() => { pickupCards.reload(); load(); }} /> : <PickupHandoffPanel info={pickups[o.id]} paid={o.payment_status === "paid"} onDone={load} />}
                    {ordersTab === "awaiting" && (
                      <p className="mt-2 rounded-lg bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-300">Awaiting buyer payment. Nothing to ship yet: the shipping deadline starts only once payment is confirmed.</p>
                    )}
                    {shipping.canGenerate && labelOpen[o.id] && (
                      <div className="mt-2 space-y-2">
                        <div className="rounded-lg border border-primary/30 bg-primary/5 p-2">
                          <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold">📦 Prepare package &amp; generate label</p>
                            <button onClick={() => fetchRates(o)} disabled={ratesLoading[o.id]} className="rounded-md bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground disabled:opacity-50">
                              {ratesLoading[o.id] ? "Loading..." : (rates[o.id] ? "Refresh" : "Get Rates")}
                            </button>
                          </div>
                          <ReturnAddressPicker value={returnAddr[o.id]} onChange={(id) => { setReturnAddr((m) => (m[o.id] === id ? m : { ...m, [o.id]: id })); setRates((s) => (s[o.id]?.some((r: any) => !r.flat) ? { ...s, [o.id]: [] } : s)); }} />
                          {(() => {
                            const pk = packFor(o);
                            const FIELD = { weightOz: "Packed weight (oz)", lengthIn: "Length (in)", widthIn: "Width (in)", heightIn: "Height (in)" } as const;
                            const shown = (k: keyof Measure) => customDims[o.id]?.[k] ?? (pk.base.measure[k] != null ? String(pk.base.measure[k]) : "");
                            const missing = missingMeasures(pk.measure);
                            return (
                              <>
                                <p className="mt-2 text-[11px] font-bold">Packaging</p>
                                <div className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-4" role="radiogroup" aria-label="Packaging">
                                  {pk.options.map((k) => {
                                    const p = LABEL_PACKAGES[k], on = pk.key === k;
                                    return (
                                      <button key={k} type="button" role="radio" aria-checked={on} data-testid={`package-${k}`} title={p.holds}
                                        onClick={() => { setPkg((m) => ({ ...m, [o.id]: k })); setCustomDims((m) => { const { [o.id]: _gone, ...rest } = m; return rest; }); setRates((m) => ({ ...m, [o.id]: [] })); void fetchRates(o, k); }}
                                        className={`min-h-11 rounded-md px-1.5 py-1 text-[11px] font-semibold leading-tight ${on ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"}`}>
                                        {p.label}{k === pk.suggested ? " · Suggested" : ""}
                                        <div className="text-[9px] font-normal opacity-80">{p.holds}</div>
                                      </button>
                                    );
                                  })}
                                </div>
                                {pk.key !== "envelope" && (
                                  <>
                                    <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
                                      {(Object.keys(FIELD) as (keyof Measure)[]).map((k) => (
                                        <label key={k} className="space-y-0.5 text-[10px] text-muted-foreground">
                                          <span>{FIELD[k]}</span>
                                          <input data-testid={`package-${k}`} inputMode="decimal" value={shown(k)} aria-invalid={!(Number(pk.measure[k]) > 0)}
                                            onChange={(e) => { setCustomDims((s) => ({ ...s, [o.id]: { weightOz: shown("weightOz"), lengthIn: shown("lengthIn"), widthIn: shown("widthIn"), heightIn: shown("heightIn"), [k]: e.target.value } })); setRates((s) => ({ ...s, [o.id]: [] })); setRateProblem((s) => ({ ...s, [o.id]: null })); }}
                                            className="h-9 w-full rounded-md bg-input px-2 text-xs text-foreground outline-none aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-amber-400" />
                                        </label>
                                      ))}
                                    </div>
                                    <p data-testid="package-note" className={`mt-1 text-[10px] leading-snug ${missing.length ? "font-semibold text-amber-300" : "text-muted-foreground"}`}>
                                      {missing.length ? `Still needed before a price can be shown: ${missing.join(", ")}.`
                                        : pk.typed ? "Using the package details you entered."
                                        : pk.base.source === "confirmed" ? "Filled in from the package details you confirmed for this order. Correct anything that changed."
                                        : pk.base.source === "listing" ? "Filled in from this product's saved weight and the package you picked. Correct anything that differs from the real package."
                                        : "Filled in with a typical packed weight for this kind of product. Weigh the package and correct it if it differs."}
                                    </p>
                                  </>
                                )}
                              </>
                            );
                          })()}
                          {protectionInfo[o.id] && (
                            <p className="mt-1 text-[10px] text-muted-foreground">
                              {protectionInfo[o.id]!.addressVerified ? "✅ Address verified" : "Address not verified"}
                              {protectionInfo[o.id]!.required && ` · insured $${protectionInfo[o.id]!.insuredUsd.toFixed(2)}${protectionInfo[o.id]!.signature ? " · signature required" : ""}`}
                            </p>
                          )}
                          {rateProblem[o.id] && !envelopeOpen[o.id] && (
                            <p data-testid="label-problem" role="alert" className="mt-2 rounded-md bg-destructive/15 px-2 py-1.5 text-[11px] font-semibold leading-snug text-destructive">{rateProblem[o.id]}</p>
                          )}
                          {!envelopeOpen[o.id] && ratesLoading[o.id] && <p className="mt-2 text-[11px] text-muted-foreground">Checking carrier prices…</p>}
                          {!envelopeOpen[o.id] && !ratesLoading[o.id] && !(rates[o.id]?.length > 0) && (
                            <button type="button" data-testid="show-postage-cost" onClick={() => fetchRates(o)}
                              className="mt-2 flex min-h-11 w-full items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">Show postage cost</button>
                          )}
                          {!envelopeOpen[o.id] && rates[o.id]?.length > 0 && (() => {
                            const list = rates[o.id]!.slice(0, 6);
                            const sel = list.find((r: any) => r.objectId === (pickedRate[o.id] ?? recommended[o.id])) ?? list[0];
                            const cost = sel.amount != null ? `$${Number(sel.amount).toFixed(2)}` : null;
                            return (
                            <div className="mt-2 space-y-1" data-testid="label-rates">
                              {list.map((r: any) => {
                                const on = r.objectId === sel.objectId;
                                return (
                                  <button
                                    key={r.objectId} type="button" aria-pressed={on}
                                    onClick={() => setPickedRate((m) => ({ ...m, [o.id]: r.objectId }))}
                                    className={`flex min-h-10 w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[11px] ${on ? "border border-primary bg-primary/15" : "bg-card hover:bg-muted"}`}
                                  >
                                    <span className="font-semibold">
                                      {recommended[o.id] === r.objectId && <span className="mr-1 rounded bg-primary px-1 py-0.5 text-[9px] font-bold text-primary-foreground">{r.buyerPaid ? "BUYER PAID FOR THIS SERVICE" : "CHEAPEST"}</span>}
                                      <span className="mr-1 rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-bold text-emerald-600">TRACKED</span>
                                      {r.provider} · {r.service}
                                    </span>
                                    <span className="font-bold text-primary">{r.amount != null ? `$${Number(r.amount).toFixed(2)}` : "Paid by the buyer"}{r.days ? ` · ${r.days}d` : ""}</span>
                                  </button>
                                );
                              })}
                              <p data-testid="label-cost" className="rounded-md bg-background/60 px-2 py-1.5 text-xs font-semibold">
                                {cost ? `Postage for this label: ${cost} (${sel.provider} ${sel.service}).` : `${sel.provider} ${sel.service}: the buyer already paid for this service at checkout.`} Nothing is bought until you generate the label.
                              </p>
                              <button type="button" data-testid="generate-label-buy" disabled={buyingLabel === o.id}
                                onClick={() => { if (window.confirm(`Generate this ${sel.provider} ${sel.service} label${cost ? ` for ${cost}` : ""}? This buys real postage.`)) void buyLabel(o, sel.objectId); }}
                                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50"><Box className="h-4 w-4" /> {buyingLabel === o.id ? "Generating…" : `Generate Shipping Label${cost ? ` · ${cost}` : ""}`}</button>
                            </div>
                            );
                          })()}
                          {envelopeOpen[o.id] && (
                            <EnvelopeMailing order={o} returnAddressId={returnAddr[o.id] ?? null} onConfirmMailed={() => confirmEnvelopeMailed(o)} onPostage={(printed) => setEnvelopePrinted((m) => ({ ...m, [o.id]: printed }))}
                              onUseTracked={() => { setEnvelopeOpen((m) => ({ ...m, [o.id]: false })); setPkg((m) => ({ ...m, [o.id]: "padded_mailer" })); setCustomDims((m) => { const { [o.id]: _gone, ...rest } = m; return rest; }); setRates((m) => ({ ...m, [o.id]: [] })); void fetchRates(o, "padded_mailer"); }} />
                          )}
                        </div>
                      </div>
                    )}
                    {ordersTab === "shipped" && (
                      <p className="mt-2 rounded-lg bg-muted px-3 py-2 text-center text-[11px] text-muted-foreground">
                        {o.envelope_mailed_at ? "Delivery is confirmed when the buyer says they received it." : "Delivery is confirmed by carrier tracking."}
                      </p>
                    )}
                    {ordersTab === "failed" && o.payment_status !== "resolved" && (
                      <button
                        onClick={() => markResolved(o)}
                        className="mt-2 w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground"
                      >
                        Mark resolved
                      </button>
                    )}
                    {(ordersTab === "to_ship" || ordersTab === "shipped" || (o.payment_status === "paid" && o.status !== "cancelled")) && (
                      <details data-testid="order-more-actions" className="mt-2 rounded-lg bg-muted/50">
                        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-center gap-1 px-3 text-[11px] font-bold text-muted-foreground hover:text-foreground"><MoreHorizontal className="h-4 w-4" /> More actions</summary>
                        <div className="space-y-2 p-2 pt-0">
                          {shipping.canPrepare && !shipping.labelReady && (
                            <div className="rounded-lg border border-border p-2">
                              <p className="mb-1 text-[11px] font-bold">I shipped with my own label</p>
                              <div className="flex gap-2">
                                <input value={tracking[o.id] || ""} onChange={(e) => setTracking({ ...tracking, [o.id]: e.target.value })} placeholder="Tracking #" aria-label="Tracking number" className="min-w-0 flex-1 rounded-lg bg-input px-3 py-2 text-xs outline-none" />
                                <select aria-label="Carrier" value={carrier[o.id] || ""} onChange={(e) => setCarrier({ ...carrier, [o.id]: e.target.value })} className="w-28 shrink-0 rounded-lg bg-input px-2 py-2 text-xs outline-none">
                                  {MANUAL_CARRIER_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                                </select>
                              </div>
                              <button onClick={() => ship(o)} className="mt-2 w-full rounded-lg bg-muted py-2 text-xs font-bold">Mark as Shipped</button>
                            </div>
                          )}
                          {(o.payment_status === "paid" && (o.status === "pending" || o.status === "shipped")) && (
                            <button onClick={() => setCancelOrder(o)} className="flex w-full items-center justify-center gap-1 rounded-lg bg-muted py-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground">
                              <XCircle className="h-3.5 w-3.5" /> Cancel order
                            </button>
                          )}
                          {o.payment_status === "paid" && o.status !== "cancelled" && (
                            <button onClick={() => refundBuyer(o)} disabled={refunding === o.id} className="flex w-full items-center justify-center gap-1 rounded-lg bg-destructive/15 py-2 text-[11px] font-bold text-destructive hover:bg-destructive/25 disabled:opacity-60">
                              <RotateCcw className="h-3.5 w-3.5" />
                              {refunding === o.id ? "Refunding…" : `Refund buyer ($${orderChargedDollars(o).toFixed(2)})`}
                            </button>
                          )}
                        </div>
                      </details>
                    )}
                    {(o.status === "delivered" || o.status === "completed" || o.shipping_status === "delivered") && <OrderReturnPanel order={o} role="seller" onChanged={load} />}
                    {o.payment_status === "refunded" && (
                      <div className="mt-2 rounded-lg bg-muted px-3 py-2 text-center text-[11px] font-semibold text-muted-foreground">
                        ✓ Refunded to buyer
                      </div>
                    )}
                    </>}
                  </div>
                );
              })}
            </div>
            </>}
          </>
        ))}

        {/* LIVE */}
        {section === "live" && (
          <>
            <SubTabs
              value={liveTab}
              onChange={setLiveTab}
              tabs={[
                { k: "upcoming", l: "Upcoming", n: counts.upcoming },
                { k: "history", l: "History", n: counts.history },
                { k: "tools", l: "Tools" },
              ]}
            />
            {liveTab !== "tools" && (
              <div className="space-y-3">
                <ManagementPagination page={managementPage(filteredStreams,recordPage).current} pages={managementPage(filteredStreams,recordPage).pages} onPage={setRecordPage} />
                {filteredStreams.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No streams</p>}
                {managementPage(filteredStreams,recordPage).rows.map((s) => (
                  <Link key={s.id} to="/store/manage/$section" params={{ section: "orders" }} search={{ show: s.id }} className="flex items-start gap-3 pb-panel p-3">
                    {s.thumbnail_url && <StorageImage loading="lazy" decoding="async" src={s.thumbnail_url} alt={s.title} className="h-16 w-20 rounded-lg object-cover" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{s.title}</p>
                      <p className="text-[11px] capitalize text-muted-foreground">{s.stream_type} · {s.status}</p>
                      <p className="text-[10px] text-muted-foreground">{new Date(s.created_at).toLocaleDateString()}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            {liveTab === "tools" && (
              <div className="space-y-2">
                <Link to="/obs-hub" className="block rounded-xl bg-gradient-to-br from-live/15 to-primary/15 border border-live/40 p-3 text-sm font-bold">
                  📡 Go Live in Browser <span className="ml-1 rounded-full bg-live px-2 py-0.5 text-[10px] text-live-foreground">NEW</span>
                  <p className="mt-0.5 text-[11px] font-normal text-muted-foreground">Stream straight from this device — no OBS needed.</p>
                </Link>
                <Link to="/sell" className="block pb-panel p-3 text-sm font-semibold">🎬 Go Live (Quick Start)</Link>
                <Link to="/obs-hub" className="block pb-panel p-3 text-sm font-semibold">🎛️ OBS / Flex Live Hub</Link>
                <div className="pb-panel p-3 text-xs text-muted-foreground">
                  <p className="font-bold text-foreground">Live shipping controls</p>
                  Switch package presets (PWE / Bubble / Box) directly from the host bar in any live stream — buyer totals recalc when the stream ends.
                </div>
              </div>
            )}
          </>
        )}

        {/* SHIPPING */}
        {section === "shipping" && (inspection ? <OwnerInspectionShipment /> : (
          <>
            {!tutorial && <div className="mb-4"><ShippingCenter /></div>}
            {!tutorial && <div className="mb-4"><LiveShippingSettingsCard /></div>}
            <SubTabs
              value={shippingTab}
              onChange={setShippingTab}
              tabs={[
                { k: "presets", l: "Envelope settings" },
                { k: "combined", l: "Smart Bundles" },
              ]}
            />
            {shippingTab === "presets" && (
              <div className="space-y-2">
                {user?.id && <SignatureWaiverSetting userId={user.id} />}
                <div className="rounded-xl border border-primary/30 bg-card p-3 space-y-2">
                  <p className="text-sm font-bold">Economy / PWE settings</p>
                  <p className="text-[11px] text-muted-foreground">Control untracked stamp & PWE shipping for low-value cards. Orders above the cap automatically upgrade to a tracked option.</p>
                  <label className="flex items-center justify-between text-xs">
                    <span>Offer untracked stamp / PWE</span>
                    <input
                      type="checkbox"
                      checked={pweSettings.enabled}
                      onChange={(e) => setPweSettings({ ...pweSettings, enabled: e.target.checked })}
                      className="h-4 w-4 accent-primary"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-muted-foreground">Max order value for untracked ($)</span>
                    <input
                      type="number" min={0} step="1"
                      value={pweSettings.max}
                      onChange={(e) => setPweSettings({ ...pweSettings, max: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg bg-input px-3 py-2 outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs">
                      <span className="text-muted-foreground">Stamp price ($)</span>
                      <input
                        type="number" min={0} step="0.01"
                        value={pweSettings.stamp}
                        onChange={(e) => setPweSettings({ ...pweSettings, stamp: Number(e.target.value) })}
                        className="mt-1 w-full rounded-lg bg-input px-3 py-2 outline-none"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="text-muted-foreground">PWE price ($)</span>
                      <input
                        type="number" min={0} step="0.01"
                        value={pweSettings.price}
                        onChange={(e) => setPweSettings({ ...pweSettings, price: Number(e.target.value) })}
                        className="mt-1 w-full rounded-lg bg-input px-3 py-2 outline-none"
                      />
                    </label>
                  </div>
                  <button
                    onClick={savePweSettings}
                    disabled={savingPwe}
                    className="w-full rounded-lg bg-primary py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
                  >
                    {savingPwe ? "Saving..." : "Save shipping settings"}
                  </button>
                </div>
                <p className="px-1 text-[11px] text-muted-foreground">Letter envelopes have no tracking and PullBid Live cannot print their postage yet. You use your own stamp, and an order is recorded as mailed only when you confirm it.</p>
              </div>
            )}
            {shippingTab === "combined" && (
              <div className="pb-panel p-4 text-sm">
                <p className="font-bold">Smart Bundles</p>
                <p className="mt-1 text-xs text-muted-foreground">When one buyer has several paid purchases from you that have not shipped — from the Marketplace or from more than one Live show — they are grouped under Orders so you can send one package. A purchase only joins a group when that does not push an earlier order past its ship-by time. Orders from other sellers are never combined.</p>
              </div>
            )}
          </>
        ))}

        {/* PAYOUTS / EARNINGS */}
        {section === "payouts" && <UnifiedFinancialCenter orders={orders} initialTab={focusOrder ? "history" : walletTab} focusPayoutId={focusOrder} />}
        {section === "rate" && (tutorial || inspection ? <p className="pb-panel p-4 text-sm">My Selling Rate shows a seller's own records and is not part of this preview.</p> : <div className="space-y-4"><SellerGrowthDashboard onOpenRate={() => {}} /><SellerRatePanel /></div>)}

        {section === "analytics" && <div className="space-y-4"><SellerSalesReport orders={orders} onOpenWallet={() => setSection("payouts")} />{!tutorial && !inspection && <SellerCommissionCard />}<div className="pb-panel p-4"><h2 className="font-bold text-primary">Store analytics</h2><p className="mt-1 text-sm text-muted-foreground">Review sales trends and shipping performance. Financial totals always come from the same Sales & Wallet ledger.</p><div className="mt-3 flex flex-wrap gap-2"><Link to="/seller/insights" className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Open insights</Link><Link to="/seller/shipping-analytics" className="rounded-lg bg-muted px-4 py-2 text-xs font-bold">Shipping analytics</Link></div></div></div>}

        {section === "settings" && (inspection ? <OwnerInspectionCustomization initialPanel="settings" /> : <div className="pb-panel p-4"><h2 className="font-bold text-primary">Seller settings</h2><p className="mt-1 text-sm text-muted-foreground">Account, identity, store design, tax and financial obligations are grouped here instead of crowding the overview.</p><div className="mt-4 grid gap-2 sm:grid-cols-2"><Link to="/settings" className="rounded-xl bg-muted p-3 text-sm font-semibold">Account settings</Link><Link to="/store-editor" className="rounded-xl bg-muted p-3 text-sm font-semibold">Store design</Link><Link to="/seller/tax-form" className="rounded-xl bg-muted p-3 text-sm font-semibold">Tax information</Link><Link to="/seller/debts" className="rounded-xl bg-muted p-3 text-sm font-semibold">Debts & recovery</Link><Link to="/seller/insurance" className="rounded-xl bg-muted p-3 text-sm font-semibold">Shipping insurance</Link><Link to="/seller/shipping" className="rounded-xl bg-muted p-3 text-sm font-semibold">Shipping preparation</Link></div></div>)}

        {/* REVIEWS */}
        {section === "offers" && user && !inspection && <SellerOffersSales sellerId={user.id} focusOfferId={focusOrder} />}
        {section === "coupons" && user && !inspection && <StoreCouponsManager sellerId={user.id} />}
        {inspection && (section === "offers" || section === "coupons") && <p className="pb-panel p-4">No authorized test records for this section. Seller actions remain unavailable in Owner Preview Mode.</p>}
        {section === "reviews" && (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2 pb-panel p-3">
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Seller rating</p>
                <div className="mt-1 flex items-center gap-1">
                  <Stars n={reviewStats.avg} />
                  <span className="text-sm font-bold">{reviewStats.avg ? reviewStats.avg.toFixed(1) : "—"}</span>
                  <span className="text-[10px] text-muted-foreground">({reviewStats.count})</span>
                </div>
              </div>
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Shipping</p>
                <div className="mt-1 flex items-center gap-1">
                  <Stars n={reviewStats.ship} />
                  <span className="text-sm font-bold">{reviewStats.ship ? reviewStats.ship.toFixed(1) : "—"}</span>
                </div>
              </div>
            </div>
            <div className="space-y-3">
              {reviews.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No reviews yet — buyers can leave one once an order is delivered.</p>}
              {reviews.map((r) => (
                <div key={r.id} className="pb-panel p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold">@{r.buyer_username}</p>
                    <span className="text-[10px] text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-[11px]">
                    <span className="flex items-center gap-1"><Stars n={r.rating} /> overall</span>
                    <span className="flex items-center gap-1"><Stars n={r.shipping_rating} /> shipping</span>
                  </div>
                  {r.comment && <p className="mt-1 text-xs text-muted-foreground">{r.comment}</p>}
                </div>
              ))}
            </div>
          </>
        )}
          </div>
        </div>
      </div>
      {cancelOrder && (
        <OrderCancellation
          order={cancelOrder}
          role="seller"
          onClose={() => setCancelOrder(null)}
          onChanged={load}
        />
      )}
      {packageScanner && <PackageScanner open onClose={() => { setPackageScanner(null); void load(); }} onScanned={() => void load()} orderId={packageScanner.orderId} captureMode={packageScanner.captureMode} />}
      <KpiDrillModal open={kpiOpen} onClose={() => setKpiOpen(null)} orders={orders} buyerMap={buyerMap} />
    </AppShell>
  );
}

function SellerPerformanceDetails({ orders, reviews }: { orders: any[]; reviews: any[] }) {
  const load = useServerFn(getSellerPerformance);
  const q = useQuery({ queryKey: ['seller-management-performance'], queryFn: () => load(), refetchInterval: 30_000 });
  const m = q.data?.metrics ?? { rating: null, completion: null, cancellation: null, onTime: null, communication: null };
  const percent = (n: number | null) => n == null ? '—' : `${n.toFixed(1)}%`;
  return <section className="pb-panel p-4">{(!q.data?.available || q.isError) && <p role="status" className="mb-3 text-xs text-muted-foreground">Verified performance totals are not available yet. No scores are estimated.</p>}<p className="mb-4 text-xs text-muted-foreground">Recorded outcomes only. Unavailable metrics are a dash; pending orders are not completed orders.</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[['Seller rating', m.rating == null ? '—' : `${m.rating.toFixed(1)} / 5`], ['Order completion rate',percent(m.completion)], ['On-time shipping rate',percent(m.onTime)], ['Cancellation rate',percent(m.cancellation)], ['Dispute rate','—'], ['Average response time','—'], ['Customer satisfaction', m.communication == null ? '—' : `${m.communication.toFixed(1)} / 5 communication rating`]].map(([label,value]) => <div key={label} className="rounded-xl bg-muted p-3"><h2 className="text-xs text-muted-foreground">{label}</h2><p className="mt-2 text-lg font-bold">{value}</p></div>)}</div><p className="mt-4 text-xs text-muted-foreground">Dispute rate, response time and historical trend reporting need verified measurement data; they are not estimated.</p></section>;
}
