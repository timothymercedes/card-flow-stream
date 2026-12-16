// Inert outside Team Testing: this file refuses every backend but the Team Testing one, and its test shipment table is
// deliberately NOT part of this project, so each read below fails closed. Kept only because carrier notices share helpers here.
import { teamTestBackend, outsideProduction, isolatedDraftBackend, nonSandboxPaymentSettingsPresent } from "./teamTestEnvironment";
import { SMART_SCAN_TEST_OWNER } from "./smartScan";
import { LIVE_TEST_ORDER, LIVE_TEST_BUYER, LIVE_TEST_SELLER } from "./teamLiveShipping";
import { assertStaffCodeUnlocked } from "./staffCode.server";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function assertOwnerSellerInspection(caller: SupabaseClient<any>, userId: string, env = process.env) {
  if (!teamTestBackend(env) || !outsideProduction(env) || isolatedDraftBackend(env) || nonSandboxPaymentSettingsPresent(env) || !["hfwpskyiedlcxnkvqvdt.supabase.co", "c--e00a2396-263e-486b-95d3-5b2a18492b6e-prod.lovable.cloud"].includes(new URL(env["SUPABASE_URL"]!).hostname) || userId !== SMART_SCAN_TEST_OWNER) throw new Error("Owner inspection is restricted to the authorized Team Testing Owner.");
  const active = await caller.rpc("security_actor_active");
  const role = await caller.rpc("has_role", { _user_id: userId, _role: "owner" });
  if (active.error || active.data !== true || role.error || role.data !== true) throw new Error("Active Owner access required.");
  await assertStaffCodeUnlocked(caller);
}
const ORDER_FIELDS = "id,seller_id,buyer_id,title,order_number,amount,shipping_amount,status,payment_status,created_at,tracking_number,carrier,label_transaction_id,prep_status,shipping_status,shipping_due_at,is_late_shipment,first_scan_at,carrier_delivered_at,shipped_at,quantity,listing_id,is_giveaway,platform_fee_cents,seller_processing_fee_cents,seller_payout_amount";
export async function readOwnerSellerInspection(caller: SupabaseClient<any>, userId: string) {
  await assertOwnerSellerInspection(caller, userId);
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const fixture = await admin.from("orders").select(ORDER_FIELDS).eq("id", LIVE_TEST_ORDER).single();
  const order = fixture.data as any;
  if (fixture.error || !order || order.seller_id !== LIVE_TEST_SELLER || order.buyer_id !== LIVE_TEST_BUYER || order.is_giveaway) throw new Error("The authorized test shipment identity could not be verified.");
  const shipment = await (admin as any).from("team_live_shipments").select("order_id,purchase_state,transaction_id,tracking_number,label_url,quote_cents,quote_currency,tracking_registered,updated_at").eq("order_id", LIVE_TEST_ORDER).maybeSingle();
  if (shipment.error) throw new Error("The existing shipment could not be read.");
  const s = shipment.data;
  const purchased = !!s && s.purchase_state === "purchased" && s.tracking_number === order.tracking_number && s.transaction_id === order.label_transaction_id;
  const [profile, listings, reviews, ownOrders] = await Promise.all([
    caller.from("profiles").select("id,username,shop_name,bio,store_logo_url,banner_url,seller_status,pwe_enabled,pwe_max_order_value,pwe_price_usd,pwe_stamp_price_usd").eq("id", userId).single(),
    caller.from("listings").select("id,title,price,auction_status,image_url,quantity,visibility,is_auction,listing_type,created_at").eq("seller_id", userId).limit(200),
    caller.from("seller_reviews").select("id,rating,comment,created_at").eq("seller_id", userId).limit(100),
    caller.from("orders").select(ORDER_FIELDS).eq("seller_id", userId).order("created_at", { ascending: false }).limit(200),
  ]);
  if (profile.error || listings.error || reviews.error || ownOrders.error) throw new Error("Seller inspection records could not be read. No empty results were substituted.");
  const { listSmartScan } = await import("./smartScan.server");
  const evidence = await listSmartScan(caller, userId, [LIVE_TEST_ORDER]);
  const [timelineRows, claimRows] = await Promise.all([
    admin.from("shipment_events").select("id,tracking_status,location,message,created_at,raw").eq("order_id", LIVE_TEST_ORDER).order("created_at", { ascending: true }).limit(100),
    admin.from("shippo_webhook_events").select("tracking_status,received_at").eq("order_id", LIVE_TEST_ORDER).limit(200),
  ]);
  const { carrierTimeline } = await import("./carrierTimeline");
  const timeline = timelineRows.error || claimRows.error ? null : carrierTimeline((Array.isArray(timelineRows.data) ? timelineRows.data : []) as any, (Array.isArray(claimRows.data) ? claimRows.data : []) as any);
  const { readMyStoreDesign } = await import("./storeAppearance.server");
  const design = await readMyStoreDesign(caller, userId);
  return { viewerId: userId, profile: profile.data as any, listings: listings.data ?? [], reviews: (reviews.data ?? []).map(r => ({ ...r, body: r.comment })), streams: [],
    orders: [...(ownOrders.data ?? []).filter((o: any) => o.id !== LIVE_TEST_ORDER), { ...order, ship_name: "Authorized test recipient", ship_city: "", ship_state: null, label_url: null }],
    evidence, design, timeline, shipment: s ? { purchaseState: s.purchase_state, tracking: s.tracking_number, labelAvailable: purchased && !!s.label_url, costCents: s.quote_cents, currency: s.quote_currency, trackingRegistered: s.tracking_registered } : null };
}
/** Releases only the already-purchased label, after the same current Owner and personal-code checks. */
export async function releaseOwnerInspectionLabel(request: Request) {
  const { createClient } = await import("@supabase/supabase-js");
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw new Error("Sign in required.");
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  const caller = createClient(process.env["SUPABASE_URL"]!, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const headers = new Headers(init?.headers); headers.set("apikey", key); headers.set("Authorization", `Bearer ${token}`); return fetch(input, { ...init, headers }); } } });
  const verified = await caller.auth.getUser(token);
  if (verified.error || !verified.data.user) throw new Error("Sign in required.");
  await assertOwnerSellerInspection(caller, verified.data.user.id);
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const [s, o] = await Promise.all([
    (admin as any).from("team_live_shipments").select("purchase_state,transaction_id,tracking_number,label_url").eq("order_id", LIVE_TEST_ORDER).single(),
    admin.from("orders").select("seller_id,buyer_id,label_transaction_id,tracking_number").eq("id", LIVE_TEST_ORDER).single(),
  ]);
  if (s.error || o.error || !s.data || !o.data || s.data.purchase_state !== "purchased" || o.data.seller_id !== LIVE_TEST_SELLER || o.data.buyer_id !== LIVE_TEST_BUYER || s.data.transaction_id !== o.data.label_transaction_id || s.data.tracking_number !== o.data.tracking_number || !s.data.label_url) throw new Error("Purchased test label unavailable.");
  const url = new URL(s.data.label_url);
  if (url.protocol !== "https:" || !["deliver.goshippo.com", "shippo-delivery.s3.amazonaws.com", "shippo-delivery.s3.us-west-2.amazonaws.com"].includes(url.hostname)) throw new Error("Unrecognized label source.");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("The purchased label could not be loaded.");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 5 * 1024 * 1024 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error("Invalid label file.");
  return bytes;
}
