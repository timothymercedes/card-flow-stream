import { PagedRecords } from '@/components/admin/ManagementKit';
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { formatCents } from "@/lib/bazaar";
import { ORDER_STATUS_LABEL } from "@/lib/bazaarCheckout";
import { approveBazaarFulfillment, markBazaarDelivered, markBazaarShipped, refundBazaarOrder } from "@/lib/bazaarCheckout.functions";
import { ClipboardCheck as HeroIcon } from "lucide-react";
import { PageTitle } from "@/components/PageKit";
import { BazaarPaymentRelease } from "@/components/bazaar/BazaarPaymentRelease";

export const Route = createFileRoute("/admin/bazaar-orders")({
  head: () => ({ meta: [{ title: "PB Bazaar Fulfillment Approval — Admin" }, { name: "description", content: "Review paid PB Bazaar orders and approve fulfillment manually." }, { property: "og:title", content: "PB Bazaar Fulfillment Approval" }, { property: "og:description", content: "Manual approval queue for PB Bazaar orders." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: QueuePage,
});

function QueuePage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const approve = useServerFn(approveBazaarFulfillment);
  const refund = useServerFn(refundBazaarOrder);
  const ship = useServerFn(markBazaarShipped);
  const deliver = useServerFn(markBazaarDelivered);
  const isAdmin = useQuery({ queryKey: ["bz-admin", user?.id], enabled: !!user, queryFn: async () => {
    const [a, o] = await Promise.all([supabase.rpc("has_role", { _user_id: user!.id, _role: "admin" }), supabase.rpc("has_role", { _user_id: user!.id, _role: "owner" })]);
    return !!(a.data || o.data);
  } });
  const queue = useQuery({ queryKey: ["bz-queue"], enabled: isAdmin.data === true, queryFn: async () => {
    const { data, error } = await supabase.from("bazaar_orders").select("id, order_number, status, environment, total_cents, tax_cents, tax_jurisdiction, paid_at, shipping_name, shipping_city, shipping_region, shipping_postal_code, bazaar_order_items(id, title, variant_label, quantity, line_total_cents, bazaar_order_item_fulfillments(status, supplier_variant_ref, supplier_unit_cost_cents, supplier_shipping_cents)), bazaar_order_refunds(amount_cents, state), bazaar_order_shipments(carrier, tracking_number, delivered_at)").in("status", ["awaiting_fulfillment_approval", "paid_inventory_exception", "fulfillment_authorized", "shipped"]).order("paid_at", { ascending: true }).limit(200);
    if (error) throw error; return data;
  } });
  // Test-payment orders stay on record but never sit in the working queue or its counts.
  const realOrders = (queue.data ?? []).filter((o) => o.environment === "live");
  const testOrders = (queue.data ?? []).filter((o) => o.environment !== "live");
  const onApprove = async (id: string) => {
    if (!confirm("Approve this order for fulfillment? This only records approval — no supplier order or payment is made.")) return;
    const r = await approve({ data: { orderId: id } });
    if (r.error) toast.error(r.error); else { toast.success("Approved for fulfillment"); void qc.invalidateQueries({ queryKey: ["bz-queue"] }); }
  };
  const after = (r: { error: string | null }, done: string) => { if (r.error) toast.error(r.error); else { toast.success(done); void qc.invalidateQueries({ queryKey: ["bz-queue"] }); } };
  const onCancel = async (id: string) => {
    const reason = prompt("Cancel this order and return the buyer's whole payment? The stock goes back on sale. Enter the reason:");
    if (reason && reason.trim().length >= 3) after(await refund({ data: { orderId: id, reason, cancelOrder: true } }), "Order cancelled and payment returned");
  };
  const onRefund = async (id: string) => {
    const dollars = prompt("Amount to return to the buyer, in dollars (for example 5.00):");
    const cents = Math.round(Number(dollars) * 100);
    if (!dollars || !Number.isFinite(cents) || cents < 1) return;
    const reason = prompt("Reason for the refund:");
    if (reason && reason.trim().length >= 3) after(await refund({ data: { orderId: id, amountCents: cents, reason, cancelOrder: false } }), "Refund issued");
  };
  const onShip = async (id: string) => {
    const carrier = prompt("Carrier (for example USPS):"); if (!carrier) return;
    const tracking = prompt("Tracking number:"); if (!tracking) return;
    after(await ship({ data: { orderId: id, carrier, tracking } }), "Marked shipped");
  };
  const onDeliver = async (id: string) => after(await deliver({ data: { orderId: id } }), "Marked delivered");
  return <AppShell><div className="mx-auto max-w-5xl space-y-5 px-3 py-5 sm:px-5"><div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="highlight" title={<>PB Bazaar fulfillment approval</>} subtitle={<>Approving here is manual: nothing is sent to a supplier and no supplier balance is spent from this page. Orders bought automatically are followed on the Owner's automatic fulfillment page. A refund goes back through the order's own payment: real orders from the live site, test orders from the private preview.</>} /></div>
    {isAdmin.data === true && <BazaarPaymentRelease />}
    {isAdmin.data === true && <p className="text-sm"><Link to="/admin/owner/bazaar-fulfillment" className="text-primary">Automatic fulfillment (Owner)</Link></p>}
    {loading || isAdmin.isLoading ? <p>Loading…</p> : !user ? <Button asChild><Link to="/auth" search={{ returnTo: "/admin/bazaar-orders" }}>Sign in</Link></Button> : !isAdmin.data ? <p role="alert">Admins only.</p>
      : queue.isLoading ? <p>Loading orders…</p> : queue.error ? <p role="alert">Couldn't load orders.</p> : !realOrders.length ? <p className="text-muted-foreground">No paid orders waiting.</p>
      : <ul className="divide-y divide-border border-t border-border"><PagedRecords rows={realOrders} as="li" label="orders">{(page) => page.map((o) => <li key={o.id} className="space-y-2 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{o.order_number} · {formatCents(o.total_cents)} <span data-testid="bazaar-order-kind" className="pb-chip ml-1 text-xs font-normal">{o.environment === "live" ? "Real payment" : "Test payment"}</span></p><p className="text-sm text-muted-foreground">{ORDER_STATUS_LABEL[o.status]} · tax {formatCents(o.tax_cents)} ({o.tax_jurisdiction}) · {o.shipping_name}, {o.shipping_city} {o.shipping_region} {o.shipping_postal_code}</p></div>
          <div className="flex flex-wrap gap-2">{o.status === "awaiting_fulfillment_approval" && <Button onClick={() => void onApprove(o.id)}>Approve fulfillment</Button>}
            {o.status === "fulfillment_authorized" && <Button onClick={() => void onShip(o.id)}>Mark shipped</Button>}
            {o.status === "shipped" && <Button onClick={() => void onDeliver(o.id)}>Mark delivered</Button>}
            {o.status !== "shipped" && <Button variant="outline" onClick={() => void onCancel(o.id)}>Cancel and refund</Button>}
            <Button variant="outline" onClick={() => void onRefund(o.id)}>Partial refund</Button></div>
          {o.status === "paid_inventory_exception" && <span className="text-sm font-semibold text-destructive">Needs manual inventory review</span>}</div>
        {(() => { const back = (o.bazaar_order_refunds ?? []).filter((r) => r.state === "confirmed").reduce((t, r) => t + r.amount_cents, 0); const sh = Array.isArray(o.bazaar_order_shipments) ? o.bazaar_order_shipments[0] : o.bazaar_order_shipments; return <>{back > 0 && <p className="text-sm font-semibold">Returned to buyer: {formatCents(back)}</p>}{sh && <p className="text-sm text-muted-foreground">Shipped with {sh.carrier} · {sh.tracking_number}</p>}</>; })()}
        <ul className="text-sm">{o.bazaar_order_items.map((i) => { const f = i.bazaar_order_item_fulfillments; return <li key={i.id}>{i.title} ({i.variant_label}) ×{i.quantity} — {formatCents(i.line_total_cents)}{f ? ` · CJ ${f.supplier_variant_ref} · cost ${formatCents((f.supplier_unit_cost_cents ?? 0) + (f.supplier_shipping_cents ?? 0))}/unit · ${f.status}` : ""}</li>; })}</ul>
      </li>)}</PagedRecords></ul>}
    {isAdmin.data === true && testOrders.length > 0 && <details data-testid="bazaar-test-records" className="rounded-lg border border-border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Test payment records ({testOrders.length})</summary>
      <p className="mt-2 text-muted-foreground">Paid with test payments before real payments opened. They are kept for history, are never fulfilled, and are left out of every count, total and alert.</p>
      <ul className="mt-2 space-y-1">{testOrders.map((o) => <li key={o.id}>{o.order_number} · {formatCents(o.total_cents)} · {ORDER_STATUS_LABEL[o.status]} · test payment</li>)}</ul>
    </details>}
  </div></AppShell>;
}
