// Read-only copy of the Marketplace checkout sums, so the cart can show the exact total before payment.
// It changes nothing: no order, hold, commission or payment record is written here.
import { calculateFees } from "@/lib/stripe.server";
import { quoteTax } from "@/lib/tax/taxProvider.server";
import { taxAddress } from "@/lib/tax/taxAddress";
import { marketplaceBuyerPlatformFeeCents } from "@/lib/feePolicy";
import { TRUSTED_MARKETPLACE_COMMISSION_RATE } from "@/lib/marketplaceCommission";
import { FEE_RULES_RELEASE_SETTING, marketplaceProcessingMode } from "./processingPolicy";
import { cartOrderSums, cartQuoteFromFees, type CartQuote } from "./cartQuote";

type Row = { id: string; amount: number; shipping_amount: number | null; seller_id: string; payment_status: string; status: string; listing_id: string | null; stream_id: string | null; insurance_fee_cents: number | null; insurance_paid_by: string | null; company_retail?: boolean | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export async function quoteCart(caller: Db, admin: Db, userId: string, input: { sellerId: string; orderIds: string[]; environment: "sandbox" | "live" }): Promise<CartQuote> {
  const { data: rows, error } = await caller.from("orders")
    .select("id, amount, shipping_amount, seller_id, payment_status, status, listing_id, stream_id, insurance_fee_cents, insurance_paid_by, company_retail")
    .in("id", input.orderIds).eq("buyer_id", userId);
  const orders = (rows ?? []) as Row[];
  if (error || orders.length !== input.orderIds.length) return { ready: false, reason: "unavailable" };
  if (orders.some((o) => o.seller_id !== input.sellerId || o.payment_status !== "awaiting_payment")) return { ready: false, reason: "unavailable" };
  const { assertPbHubOrdersOpen } = await import("./pbHubLaunch.server");
  await assertPbHubOrdersOpen(admin, orders);
  // Live show fees depend on the buyer's payment count in the show and are shown at payment.
  if (orders.some((o) => !!o.stream_id)) return { ready: false, reason: "live" };

  const [{ data: buyer }, { data: acct }] = await Promise.all([
    caller.from("profiles").select("address_country,address_state,address_zip,address_line1,address_city").eq("id", userId).maybeSingle(),
    admin.from("stripe_accounts").select("country").eq("seller_id", input.sellerId).maybeSingle(),
  ]);
  const buyerCountry = String(buyer?.address_country || "US").toUpperCase().trim();
  const buyerState = String(buyer?.address_state || "").toUpperCase().trim() || null;
  // PB Store company retail: PullBid Live (US) is the merchant and pays its own card processing.
  const { companyRetailCheckout } = await import("./companyRetail");
  const retailKind = companyRetailCheckout(orders);
  if (retailKind === "mixed") return { ready: false, reason: "unavailable" };
  const companyRetail = retailKind === "all";
  const sellerCountry = companyRetail ? "US" : String(acct?.country || "US").toUpperCase().trim();
  const isInternational = buyerCountry !== sellerCountry && (buyerCountry !== "US" || sellerCountry !== "US");

  // Package protection that checkout adds to $100+ packages is counted here too, without saving it.
  const { packageProtection } = await import("./shippingProtection");
  const { getDefaultProvider } = await import("@/server/insurance");
  const priced = await Promise.all(orders.map(async (o) => {
    const merch = Math.max(0, Math.round(Number(o.amount) * 100) - Math.round(Number(o.shipping_amount || 0) * 100));
    const p = packageProtection(merch);
    if (!p.required || (o.insurance_paid_by === "buyer" && Number(o.insurance_fee_cents) > 0)) return o;
    const q = await getDefaultProvider().quote({ coverageCents: p.insureCents });
    return { ...o, insurance_fee_cents: q.feeCents, insurance_paid_by: "buyer" };
  }));
  const sums = cartOrderSums(priced);

  const { liveSalesAccess } = await import("./paymentConfirmation");
  const { controlledSalesSettings } = await import("./liveTestAccounts.server");
  const controlledLive = input.environment === "live" && liveSalesAccess(await controlledSalesSettings(process.env), { buyerId: userId, sellerId: input.sellerId }) === "controlled";
  let taxCents: number | null = null, taxNote: string | null = null, taxProvider: string | null = null;
  if (!buyerState && buyerCountry === "US") taxNote = "Add your shipping address to see sales tax.";
  else {
    try {
      // Same delivery address the payment page taxes: the order's own ship-to, else the saved address.
      const { data: shipRows, error: shipErr } = await admin.from("orders").select("id, ship_address, ship_city, ship_state, ship_zip, ship_country").in("id", input.orderIds).eq("buyer_id", userId);
      if (shipErr) throw new Error("Tax could not be worked out right now.");
      const shipById = new Map(((shipRows ?? []) as Array<{ id: string } & import("./tax/taxAddress").OrderShipTo>).map((r) => [String(r.id), r]));
      const quotes = await Promise.all(orders.map((o) => {
        const shippingCents = Math.round(Number(o.shipping_amount || 0) * 100);
        return quoteTax({ preview: true, itemCents: Math.max(0, Math.round(Number(o.amount) * 100) - shippingCents), shippingCents, ...taxAddress(shipById.get(o.id), buyer), sellerId: input.sellerId, environment: input.environment, orderRef: o.id, ...(controlledLive ? { controlledLive: true } : {}) });
      }));
      taxCents = quotes.reduce((a, q) => a + q.taxCents, 0);
      taxProvider = quotes[0]?.provider ?? null;
    } catch (e) { taxNote = e instanceof Error ? e.message : "Tax could not be worked out right now."; }
  }

  const listingIds = orders.map((o) => o.listing_id).filter(Boolean) as string[];
  let marketplaceChannel = true;
  if (listingIds.length) {
    const { data: ch } = await admin.from("listings").select("id, channel").in("id", listingIds);
    marketplaceChannel = ((ch ?? []) as Array<{ channel: string | null }>).every((l) => !l.channel || l.channel === "marketplace");
  }
  const mode = companyRetail ? "seller_absorbed" as const : marketplaceProcessingMode(input.environment, process.env[FEE_RULES_RELEASE_SETTING]);
  const fees = calculateFees(sums.itemsCents, {
    isInternational, commissionRate: TRUSTED_MARKETPLACE_COMMISSION_RATE,
    platformFeeCentsOverride: marketplaceChannel ? marketplaceBuyerPlatformFeeCents(sums.itemsCents) : 0,
    sellerAbsorbedFeeCentsOverride: 0, feeSplitMode: mode,
    extraChargeCents: sums.shippingCents + (taxCents ?? 0) + sums.insuranceCents,
  });
  return cartQuoteFromFees({ ...sums, taxCents, platformFeeCents: fees.platformFee, intlFeeCents: fees.intlFee, buyerProcessingFeeCents: Number(fees.buyerProcessingFee ?? 0), sellerPaysProcessing: mode === "seller_absorbed", taxNote, taxProvider });
}
