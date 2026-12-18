/**
 * Instant payment receipts. Called only after a signed payment event has marked
 * orders paid. One email per order (idempotency key receipt-<orderId>), so
 * webhook retries or overlapping settlement paths never send twice. Never throws.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { receiptBreakdown } from "./orderReceipt";

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

async function recipient(userId: string) {
  const [{ data: u }, { data: p }] = await Promise.all([
    supabaseAdmin.auth.admin.getUserById(userId),
    supabaseAdmin.from("profiles").select("username").eq("id", userId).maybeSingle(),
  ]);
  return { email: u?.user?.email ?? null, username: p?.username ?? undefined };
}

/**
 * The seller's paid-sale alert: one in-app notice per order (the bell, the instant popup and the Seller Action Center
 * all read it) and one push where the seller allows it. Written only for orders the database already shows as paid,
 * so an unpaid win or an open checkout never produces it; a repeat of the same payment notice adds nothing.
 */
export async function notifySellersOfPaidSales(orderIds: string[]): Promise<void> {
  try {
    if (!orderIds.length) return;
    const { paidSaleBody, paidSaleLink } = await import("./paidSaleNotice");
    const { data: orders } = await supabaseAdmin.from("orders")
      .select("id,order_number,title,amount,shipping_amount,seller_id,stream_id,company_retail,payment_status").in("id", orderIds).eq("payment_status", "paid");
    for (const o of orders ?? []) {
      if (!o.seller_id) continue;
      const link = paidSaleLink(o.id);
      const { count, error: readError } = await supabaseAdmin.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", o.seller_id).eq("type", "sale").eq("link", link);
      if (readError || (count ?? 0) > 0) continue;
      const body = paidSaleBody(o);
      const { error } = await supabaseAdmin.from("notifications").insert({ user_id: o.seller_id, type: "sale", body, link });
      if (error) { console.error("paid sale notice refused", o.id, error.code); continue; }
      try {
        const { sendPushToUsers } = await import("@/server/push.server");
        await sendPushToUsers([o.seller_id], { title: "New paid order", body: body.replace(/^💰\s*/, ""), url: link, tag: `sale-${o.id}` }, "seller");
      } catch (e) { console.error("paid sale push failed", o.id, (e as Error).message); }
    }
  } catch (e) { console.error("notifySellersOfPaidSales", e); }
}

export async function sendMarketplaceReceipts(orderIds: string[]): Promise<void> {
  // Every settlement path calls this once its orders are paid, so the seller's alert lives here too.
  await notifySellersOfPaidSales(orderIds);
  try {
    if (!orderIds.length) return;
    const { data: orders } = await supabaseAdmin.from("orders")
      .select("id,order_number,title,amount,shipping_amount,tax_cents,platform_fee_cents,buyer_processing_fee_cents,final_charged_total_cents,buyer_id,payment_status,stream_id").in("id", orderIds).eq("payment_status", "paid");
    if (!orders?.length) return;
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    for (const o of orders) {
      const { email, username } = await recipient(o.buyer_id);
      if (!email) continue;
      // The receipt lists the same parts the order records: item (the accepted offer, when there was one), shipping, tax and fees.
      const { parts, totalCents: cents } = receiptBreakdown(o);
      const { data: ev } = o.stream_id ? await (supabaseAdmin as any).from("live_sale_evidence_orders").select("photo_status").eq("order_id", o.id).maybeSingle() : { data: null };
      await sendTemplateEmail("order-receipt", email, {
        templateData: { username, evidenceNote: ev?.photo_status === "verified", division: o.stream_id ? "Live" : "Marketplace", total: usd(cents), ordersPath: "/orders",
          lines: [{ orderNumber: o.order_number ?? o.id.slice(0, 8), title: o.title ?? "Your item", amount: usd(cents), parts: parts.map((p) => ({ label: p.label, amount: usd(p.cents) })) }] },
        idempotencyKey: `receipt-${o.id}`,
      }).catch((e) => console.error("receipt email failed", o.id, e));
    }
  } catch (e) { console.error("sendMarketplaceReceipts", e); }
}

export async function sendBazaarReceipt(orderId: string): Promise<void> {
  try {
    const { data: o } = await supabaseAdmin.from("bazaar_orders")
      .select("id,order_number,total_cents,buyer_id,bazaar_order_items(title,variant_label,quantity,line_total_cents)").eq("id", orderId).maybeSingle();
    if (!o?.buyer_id) return;
    const { email, username } = await recipient(o.buyer_id);
    if (!email) return;
    const lines = ((o as any).bazaar_order_items ?? []).map((i: any) => ({
      orderNumber: o.order_number, title: `${i.title}${i.variant_label ? ` (${i.variant_label})` : ""} × ${i.quantity}`, amount: usd(i.line_total_cents ?? 0) }));
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    await sendTemplateEmail("order-receipt", email, {
      templateData: { username, division: "PB Bazaar", total: usd(o.total_cents ?? 0), ordersPath: `/bazaar/orders/${o.id}`, lines },
      idempotencyKey: `receipt-bazaar-${o.id}`,
    });
  } catch (e) { console.error("sendBazaarReceipt", e); }
}
