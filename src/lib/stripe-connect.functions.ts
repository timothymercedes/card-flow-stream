import { FEE_RULES_RELEASE_SETTING, marketplaceProcessingMode } from "./processingPolicy";
import { describePayoutDestination } from "./payoutDestination";
import { assertPayoutStepUp } from "./payoutStepUp.server";
import { createServerFn } from "@tanstack/react-start";
import { privateShowTipAllowed, tipAmountProblem } from "@/lib/tipAmount";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { marketplaceBuyerPlatformFeeCents } from "@/lib/feePolicy";
import { trustedCommissionRate, TRUSTED_MARKETPLACE_COMMISSION_RATE } from "@/lib/marketplaceCommission";
import { getStripe } from "@/lib/paymentClients.server";
import { calculateFees, calculateTipFees, promotionDurationSeconds } from "@/lib/stripe.server";
import { quoteTax } from "@/lib/tax/taxProvider.server";
import { taxAddress } from "@/lib/tax/taxAddress";
import { z } from "zod";
import { liveSalesAccess, mayPersistMarketplacePayment } from "./paymentConfirmation";
import { validatePaymentReturnUrl } from "./checkoutReturnOrigin";
import { isPromotionPackage } from "./promotionPackages";
import { assertCurrentPaymentActor, verifyConnectOwner } from "./stripeOwnership";
import { teamTestBackend } from "./teamTestEnvironment";
import { assertActiveBearer, requestReadClient } from "./securityAccount.server";
import { deliverySelectionSchema } from "./buyerDelivery";
import { connectTable, isStripeTestKey, saveConnectSnapshot } from "./connectStatus";
import { connectStripe, currentConnectEnv } from "./connectEnv.server";
import { sellerRequirementLabels } from "./sellerRequirements";
import { sellerPrefill, type SellingAs } from "./sellerOnboardingPrefill";
import { marketplaceCheckoutOptions } from "./marketplaceCheckoutOptions";

/** Stripe onboarding links may only send sellers back to this app's own pages. */
function assertAppReturnUrls(data: { returnUrl: string; refreshUrl: string }, previewAllowed = false) {
  data.returnUrl = validatePaymentReturnUrl(data.returnUrl, process.env["PUBLIC_APP_URL"], false, previewAllowed);
  data.refreshUrl = validatePaymentReturnUrl(data.refreshUrl, process.env["PUBLIC_APP_URL"], false, previewAllowed);
}

async function getOptionalPaymentActor() {
  try {
    const request = getRequest();
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) return null;
    const db = requestReadClient(authHeader);
    const userId = await assertActiveBearer(db, authHeader);
    return { db, userId };
  } catch (error) {
    void error;
    return null;
  }
}

/** Browser key for saved cards, tips and promotions: the real one only on the published site, the Owner's test key elsewhere. */
export const getStripePublishableKey = createServerFn({ method: "GET" }).handler(async () => {
  const { browserKey } = await import("./paymentBrowserKey.server");
  const r = browserKey(currentConnectEnv() === "live" ? "live" : "sandbox");
  if ("error" in r) throw new Error(r.error);
  return { publishableKey: r.publishableKey };
});

/** Browser key for an embedded checkout in the given environment. "live" is answered only on the published site. */
export const getCheckoutBrowserKey = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ environment: z.enum(["sandbox", "live"]) }).parse(input))
  .handler(async ({ data }): Promise<{ publishableKey: string } | { error: string }> => {
    const { browserKey } = await import("./paymentBrowserKey.server");
    return browserKey(data.environment);
  });

/**
 * Create or reuse the seller's own Stripe Express account and return an onboarding link.
 * Previews use Stripe test mode and a separate test table; only the published site uses real accounts.
 */
/** Shared by both entry points below: create or reuse the seller's own Stripe account and return its onboarding link. */
async function buildOnboardingLink(data: { returnUrl: string; refreshUrl: string; sellingAs?: SellingAs }, context: { userId: string; supabase: any }) {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const env = currentConnectEnv();
    assertAppReturnUrls(data, env === "test");
    await assertCurrentPaymentActor(context.supabase, userId);
    const stripe = connectStripe(env);
    const accounts = () => (supabaseAdmin as any).from(connectTable(env));

    const readOwn = async () => {
      const { data: existing, error } = await accounts().select("stripe_account_id").eq("seller_id", userId).maybeSingle();
      if (error) throw new Error("Seller account lookup is unavailable.");
      return (existing as any)?.stripe_account_id as string | undefined;
    };
    let stripeAccountId = await readOwn();

    if (!stripeAccountId) {
      const { data: userData } = await supabaseAdmin.auth.admin.getUserById(userId);
      const email = userData.user?.email;
      // The same key on a retry returns the same Stripe account instead of creating a second one.
      // Once payout control is released here, a new account pays out only when PullBid Live asks, from its first day.
      const { payoutControlEnforcedHere } = await import("./payoutControl.server");
      const onRequest = await payoutControlEnforcedHere();
      const base = {
        type: "express" as const,
        ...(onRequest ? { settings: { payouts: { schedule: { interval: "manual" as const } } } } : {}),
        ...(email ? { email } : {}),
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: { seller_id: userId },
      };
      const baseKey = `connect-account:${env}:${userId}${onRequest ? ":on-request" : ""}`;
      // What the member already gave PullBid Live is filled in for them (new account only). If the provider refuses any
      // of it, the account is created without it and the seller types those details in, exactly as before.
      // One key per seller whatever was chosen, so two requests can never create two accounts: a second request with
      // different details is refused by the provider instead. A request that does not say how the seller sells
      // (the Sales & Wallet button) fills nothing in, so nobody is recorded as an individual without being asked.
      let prefill = {};
      if (data.sellingAs === "individual" || data.sellingAs === "business") {
        const { data: own } = await supabaseAdmin.from("profiles").select("full_name, username, phone, phone_verified, address_line1, address_city, address_state, address_zip, address_country").eq("id", userId).maybeSingle();
        const o = (own ?? {}) as Record<string, unknown>;
        const text = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null);
        prefill = sellerPrefill({ email: email ?? null, fullName: text("full_name"), username: text("username"), phone: text("phone"), phoneVerified: o["phone_verified"] === true,
          addressLine1: text("address_line1"), addressCity: text("address_city"), addressState: text("address_state"), addressZip: text("address_zip"), addressCountry: text("address_country") }, data.sellingAs);
      }
      let account;
      try {
        account = await stripe.accounts.create({ ...base, ...prefill }, { idempotencyKey: baseKey });
      } catch (e) {
        // Only a refusal of the details themselves is retried without them (the provider keeps no result for such a refusal).
        if ((e as { type?: string })?.type !== "StripeInvalidRequestError" || !Object.keys(prefill).length) throw e;
        console.error("Seller prefill was refused; creating the account without it", { code: (e as { code?: string })?.code ?? null, param: (e as { param?: string })?.param ?? null });
        account = await stripe.accounts.create(base, { idempotencyKey: baseKey });
      }
      const { error: saveError } = await accounts().insert({ seller_id: userId, stripe_account_id: account.id });
      if (saveError) {
        // A second click may have saved it first; anything else is a real failure.
        if ((await readOwn()) !== account.id) throw new Error("Seller account could not be saved.");
      }
      stripeAccountId = account.id;
    }

    await verifyConnectOwner(stripe, stripeAccountId, userId);
    await assertCurrentPaymentActor(context.supabase, userId);
    const link = await stripe.accountLinks.create({
      account: stripeAccountId,
      return_url: data.returnUrl,
      refresh_url: data.refreshUrl,
      type: "account_onboarding",
    });

    return { url: link.url, stripeAccountId, environment: env };
}

export const createConnectOnboardingLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { returnUrl: string; refreshUrl: string }) => {
    if (!data.returnUrl || !data.refreshUrl) throw new Error("Missing URLs");
    return data;
  })
  .handler(async ({ data, context }) => buildOnboardingLink(data, context));

export type SellerVerificationStart =
  | { ok: true; url: string; environment: "test" | "live" }
  | { ok: false; code: "return_page" | "sign_in" | "account_mismatch" | "records" | "stripe_setup" | "stripe_unavailable"; };

/**
 * Seller verification entry point that says why it could not start. The same checks as above run first; the
 * answer is a short reason code, never a provider message, so nothing private reaches the browser and the
 * seller is told what to do instead of "Please try again".
 */
export const startSellerVerification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { returnUrl: string; refreshUrl: string; sellingAs?: SellingAs }) => {
    if (!data.returnUrl || !data.refreshUrl) throw new Error("Missing URLs");
    return { returnUrl: String(data.returnUrl), refreshUrl: String(data.refreshUrl), ...(data.sellingAs === "business" || data.sellingAs === "individual" ? { sellingAs: data.sellingAs } : {}) };
  })
  .handler(async ({ data, context }): Promise<SellerVerificationStart> => {
    try {
      const link = await buildOnboardingLink(data, context);
      return { ok: true, url: link.url, environment: link.environment };
    } catch (e) {
      const error = e as { message?: string; type?: string; code?: string; statusCode?: number };
      const message = error?.message ?? "";
      // Reason only: provider bodies and identifiers are never logged or returned.
      console.error("Seller verification could not start", { type: error?.type ?? "app", code: error?.code ?? null, status: error?.statusCode ?? null, reason: /^(Invalid payment return address\.|Payment access unavailable\.|Seller account ownership could not be verified\.|Seller account lookup is unavailable\.|Seller account could not be saved\.)$/.test(message) ? message : "provider" });
      if (message === "Invalid payment return address.") return { ok: false, code: "return_page" };
      if (message === "Payment access unavailable.") return { ok: false, code: "sign_in" };
      if (message === "Seller account ownership could not be verified.") return { ok: false, code: "account_mismatch" };
      if (message === "Seller account lookup is unavailable." || message === "Seller account could not be saved.") return { ok: false, code: "records" };
      if (typeof error?.type === "string" && /Stripe(InvalidRequest|Permission|Authentication)Error/.test(error.type)) return { ok: false, code: "stripe_setup" };
      return { ok: false, code: "stripe_unavailable" };
    }
  });

/**
 * Read the seller's account from Stripe and store what Stripe has actually enabled.
 */
export const syncConnectAccountStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    try {
      const env = currentConnectEnv();
      await assertCurrentPaymentActor(context.supabase, userId);
      const stripe = connectStripe(env);

      const { data: row } = await (supabaseAdmin as any)
        .from(connectTable(env))
        .select("stripe_account_id")
        .eq("seller_id", userId)
        .maybeSingle();

      if (!row || !(row as any).stripe_account_id) {
        return { connected: false as const };
      }

      const account = await verifyConnectOwner(stripe, (row as any).stripe_account_id, userId);
      await assertCurrentPaymentActor(context.supabase, userId);
      const saved = await saveConnectSnapshot(supabaseAdmin as any, env, account as any);
      if (!saved || saved.sellerId !== userId) throw new Error("Seller account ownership could not be verified.");

      // The Owner never approves their own seller account: the database confirms it from recorded facts (real Stripe
      // verification, seller agreement, mailing address, account standing) and writes the audit line. Live mode only.
      let ownerEligibility: { eligible: boolean; missing: string[] } | null = null;
      if (env === "live") {
        const { data: isOwner } = await supabaseAdmin.rpc("has_role" as any, { _user_id: userId, _role: "owner" });
        if (isOwner) {
          const { data: res, error: eligErr } = await supabaseAdmin.rpc("owner_seller_eligibility_apply" as any, { _user: userId });
          if (!eligErr && res) ownerEligibility = { eligible: (res as any).eligible === true, missing: Array.isArray((res as any).missing) ? (res as any).missing.map(String) : [] };
        }
      }

      return {
        connected: true as const,
        owner_eligibility: ownerEligibility,
        charges_enabled: saved.chargesEnabled,
        payouts_enabled: saved.payoutsEnabled,
        details_submitted: saved.detailsSubmitted,
        transfers_active: saved.transfersActive,
        onboarding_status: saved.status,
        environment: env,
        // What Stripe still asks for, in plain words (never the raw codes or any personal detail).
        outstanding: sellerRequirementLabels([...((account as any).requirements?.past_due ?? []), ...((account as any).requirements?.currently_due ?? [])]),
        under_review: ((account as any).requirements?.pending_verification ?? []).length > 0,
      };
    } catch (e: any) {
      // Never log provider response bodies.
      return {
        connected: false as const,
        error: "Seller account status is unavailable.",
      };
    }
  });

/** Which Stripe mode this address uses for seller payout setup, and whether test mode is ready. */
export const getConnectEnvironment = createServerFn({ method: "GET" }).handler(async () => {
  const environment = currentConnectEnv();
  return { environment, ready: environment === "live" || isStripeTestKey(process.env["STRIPE_TEST_SECRET_KEY"]) };
});

/**
 * Get the seller's current Connect status from our database.
 */
export const getMyConnectStatus = createServerFn({ method: "GET" }).handler(async () => {
  const actor = await getOptionalPaymentActor();
  if (!actor) return null;

  try {
    const environment = currentConnectEnv();
    const columns = environment === "live"
      ? "stripe_account_id, charges_enabled, payouts_enabled, details_submitted, deliveries_count"
      : "stripe_account_id, charges_enabled, payouts_enabled, details_submitted, transfers_active, onboarding_status";
    const { data, error } = await (actor.db as any)
      .from(connectTable(environment))
      .select(columns)
      .eq("seller_id", actor.userId)
      .maybeSingle();
    if (error) throw error;
    return data ? {
      ...(data as Record<string, unknown>), environment,
      charges_enabled: data.charges_enabled === true,
      payouts_enabled: data.payouts_enabled === true,
      details_submitted: data.details_submitted === true,
      transfers_active: typeof data.transfers_active === "boolean" ? data.transfers_active : undefined,
    } : null;
  } catch (error) {
    void error;
    return null;
  }
});

/**
 * Create a marketplace PaymentIntent for a buyer purchasing from a seller.
 * Splits Stripe processing fees ~50/50 via a buyer service fee, takes 5% platform fee.
 */
export const createMarketplaceCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({
    sellerId: z.guid(), orderId: z.string().uuid().optional(),
    orderIds: z.array(z.string().uuid()).min(1).max(50).optional(),
    subtotalCents: z.number().int().nonnegative().optional(),
    environment: z.enum(["sandbox", "live"]), returnUrl: z.string().url(),
    deliverySelection: deliverySelectionSchema.optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertCheckoutEnvironment, createStripeClient, getStripeErrorMessage } = await import("@/lib/paymentClients.server");
    // Set while a production test payment is reserved but its checkout has not opened yet; a failure in between gives the amount back.
    let productionTestKey: string | null = null;
    // How long each part took, written to the server log only, so a slow payment form can be traced to its cause.
    const startedAt = Date.now(); const marks: string[] = [];
    const mark = (step: string) => { marks.push(`${step}=${Date.now() - startedAt}ms`); };
    try {
    if (import.meta.env.DEV && data.environment !== "sandbox") throw new Error("Only Stripe test mode is allowed in preview");
    // The published site takes real payments only; a caller cannot ask for a test checkout there.
    assertCheckoutEnvironment(data.environment);
    // Stage 1: real Marketplace checkout stays closed until the owner releases it.
    // The one exception is an owner-approved controlled test between two named test accounts.
    const { controlledSalesSettings, liveSalesClosedMessage } = await import("./liveTestAccounts.server");
    const liveAccess = data.environment === "live" ? liveSalesAccess(await controlledSalesSettings(process.env), { buyerId: userId, sellerId: data.sellerId }) : null;
    if (liveAccess === "closed") throw new Error(await liveSalesClosedMessage({ buyerId: userId, sellerId: data.sellerId }));
    // PB Store is company retail: PullBid Live is the merchant, so there is no seller account, transfer, commission or payout gate.
    const { companyRetailCheckout, COMPANY_RETAIL_MIXED_MESSAGE, COMPANY_RETAIL_ORDER_ACCOUNTING } = await import("./companyRetail");
    const requestedIds = data.orderIds && data.orderIds.length > 0 ? data.orderIds : (data.orderId ? [data.orderId] : []);
    const { data: retailRows } = requestedIds.length ? await supabaseAdmin.from("orders").select("id, company_retail, listing_id").in("id", requestedIds).eq("buyer_id", userId) : { data: [] };
    const { assertPbHubOrdersOpen } = await import("./pbHubLaunch.server");
    await assertPbHubOrdersOpen(supabaseAdmin, retailRows ?? []);
    const retailKind = companyRetailCheckout((retailRows ?? []) as Array<{ company_retail: boolean }>);
    if (retailKind === "mixed") throw new Error(COMPANY_RETAIL_MIXED_MESSAGE);
    const companyRetail = retailKind === "all";
    // Test-mode Marketplace sessions make no seller transfer, so only real sales pass the payout-control gate.
    if (data.environment === "live" && !companyRetail) { const { assertSellerPayoutControlled } = await import("./payoutControl.server"); await assertSellerPayoutControlled(data.sellerId); }
    const controlledLive = liveAccess === "controlled";
    mark("gates");
    const stripe = createStripeClient(data.environment);
    data.returnUrl = validatePaymentReturnUrl(data.returnUrl, process.env["PUBLIC_APP_URL"]);

    // Test payments look at the seller's TEST payment account first (the one test sellers set up); a seller with only a
    // real account can still be test-checked-out, because a test payment never moves money to a seller.
    const readSellerAccount = async (table: "stripe_test_accounts" | "stripe_accounts") => (await supabaseAdmin
      .from(table as "stripe_accounts")
      .select("stripe_account_id, charges_enabled, country")
      .eq("seller_id", data.sellerId)
      .maybeSingle()).data;
    const testSellerAcct = !companyRetail && data.environment === "sandbox" ? await readSellerAccount("stripe_test_accounts") : null;
    const sellerAcct = companyRetail ? null : testSellerAcct?.charges_enabled ? testSellerAcct : await readSellerAccount("stripe_accounts");

    if (!companyRetail && (!sellerAcct || !(sellerAcct as any).charges_enabled)) {
      throw new Error("Seller is not ready to accept payments");
    }

    const orderIds = data.orderIds && data.orderIds.length > 0
      ? data.orderIds
      : (data.orderId ? [data.orderId] : []);
    if (new Set(orderIds).size !== orderIds.length) throw new Error("Duplicate orders");
    if (orderIds.length === 0) throw new Error("No orders to pay");

    // Authoritative: fetch the buyer's unpaid orders for this seller from DB.
    const { data: orderRows, error: orderErr } = await context.supabase
      .from("orders")
      .select("id, amount, shipping_amount, buyer_id, seller_id, payment_status, status, listing_id, stream_id, commission_rate, created_at, title, insurance_fee_cents, insurance_paid_by, quantity, ship_country, delivery_choice")
      .in("id", orderIds).eq("buyer_id", userId);
    if (orderErr) throw new Error(orderErr.message);
    if (!orderRows || orderRows.length !== orderIds.length) {
      throw new Error("Order(s) not found");
    }
    for (const o of orderRows as any[]) {
      if (o.buyer_id !== userId) throw new Error("Order does not belong to you");
      if (o.seller_id !== data.sellerId) throw new Error("Order seller mismatch");
      if (o.payment_status !== "awaiting_payment") throw new Error("Order already paid");
      if (["cancelled", "canceled", "refunded", "closed"].includes(o.status)) throw new Error("Order is no longer payable");
    }
    // Live wins use only in-show payment recovery, never a Marketplace Checkout Session.
    if ((orderRows as any[]).some(o => o.stream_id)) throw new Error('Live auction wins must be paid inside the active live show. They cannot enter Marketplace checkout.');
    // A listing the seller now offers for Local Pickup only is never paid as a shipped order (no shipping charge, no
    // shipping checkout). The database already refuses new shipping orders for it; this covers one opened earlier.
    {
      const listingIds = [...new Set((orderRows as any[]).map((o) => o.listing_id).filter(Boolean).map(String))];
      if (listingIds.length) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: pickupOnly, error: pickupErr } = await (supabaseAdmin as any).from("listing_pickup_options").select("listing_id").in("listing_id", listingIds).eq("mode", "pickup");
        if (pickupErr) throw new Error("We could not confirm how this item is delivered. Please try again.");
        if ((pickupOnly ?? []).length > 0) throw new Error("This item is now Local Pickup only and cannot be shipped. Remove it from your cart and arrange pickup from the listing.");
      }
    }
    // An item someone else has already bought can never be paid for again.
    {
      const { findSoldOrderIds } = await import("./cartAvailability.server");
      const { CART_SOLD_MESSAGE } = await import("./cartAvailability");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      if ((await findSoldOrderIds(supabaseAdmin, orderRows as any[])).length > 0) throw new Error(CART_SOLD_MESSAGE);
    }
    // Accepted offers: the item is charged at the offer, never the listing price, and only inside its payment time.
    {
      const { assertOfferOrdersPayable } = await import("./acceptedOfferCheckout.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await assertOfferOrdersPayable(supabaseAdmin, userId, orderRows as any[]);
      // Accepted Vault offers: exactly the agreed amount, only inside the payment time.
      const { assertVaultOfferOrdersPayable } = await import("./vaultOfferCheckout.server");
      await assertVaultOfferOrdersPayable(supabaseAdmin, userId, orderRows as any[]);
    }
    mark("orders");
    // Shipping rules: one combined, rule-based shipping charge per seller package.
    {
      const { applyCombinedShipping } = await import("./shippingEnforce.server");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      if (data.deliverySelection && data.environment === "sandbox") {
        const { applySandboxBuyerDelivery } = await import("./buyerDelivery.server");
        await applySandboxBuyerDelivery(supabaseAdmin, userId, orderRows as any[], data.deliverySelection, mayPersistMarketplacePayment(data.environment, teamTestBackend(process.env)));
      } else if (data.deliverySelection) {
        // Real payment: a faster service the buyer chose is charged at the price shown to them; standard is the usual rule.
        const { applyLiveBuyerDelivery } = await import("./buyerDelivery.server");
        if ((await applyLiveBuyerDelivery(supabaseAdmin, userId, orderRows as any[], data.deliverySelection)) === "standard") await applyCombinedShipping(supabaseAdmin, orderRows as any[]);
      } else {
        // No choice sent on a real payment: an earlier faster-service choice must not stay on an order charged at standard.
        if (data.environment === "live") {
          const { restoreLiveDeliveryRows } = await import("./buyerDelivery.server");
          await restoreLiveDeliveryRows(supabaseAdmin, userId, orderRows as any[]);
        }
        await applyCombinedShipping(supabaseAdmin, orderRows as any[]);
      }
    }
    mark("shipping");
    // Buyer & Seller Protection: each package with $100+ merchandise must carry buyer-paid insurance.
    {
      const { packageProtection } = await import("./shippingProtection");
      const { getDefaultProvider } = await import("@/server/insurance");
      for (const o of orderRows as any[]) {
        const merchCents = Math.max(0, Math.round(Number(o.amount) * 100) - Math.round(Number(o.shipping_amount || 0) * 100));
        const p = packageProtection(merchCents);
        if (!p.required || (o.insurance_paid_by === "buyer" && Number(o.insurance_fee_cents) > 0)) continue;
        const provider = getDefaultProvider();
        const q = await provider.quote({ coverageCents: p.insureCents });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        await supabaseAdmin.from("orders").update({
          insurance_status: "requested", insurance_provider: provider.code, insurance_coverage_cents: p.insureCents,
          insurance_fee_cents: q.feeCents, insurance_paid_by: "buyer", insurance_added_post_purchase: false,
        } as any).eq("id", o.id).eq("payment_status", "awaiting_payment");
        o.insurance_fee_cents = q.feeCents; o.insurance_paid_by = "buyer";
      }
    }
    if (data.environment === "live") await verifyConnectOwner(stripe, (sellerAcct as any).stripe_account_id, data.sellerId);
    const orderTotalCents = (orderRows as any[]).reduce(
      (a, o) => a + Math.round(Number(o.amount) * 100),
      0,
    );
    const subtotalCents = (orderRows as any[]).reduce(
      (a, o) => a + Math.max(0, Math.round(Number(o.amount) * 100) - Math.round(Number(o.shipping_amount || 0) * 100)),
      0,
    );
    const totalShippingCents = (orderRows as any[]).reduce(
      (a, o) => a + Math.round(Number(o.shipping_amount || 0) * 100),
      0,
    );
    if (orderTotalCents < 50 || subtotalCents < 0) throw new Error("Amount too low");

    // Phase 11: buyer risk restrictions. Block purchase if frozen / blocked
    // or above an admin-applied cents_limit.
    {
      const { data: canBuy } = await (supabaseAdmin.rpc as any)(
        "buyer_can_purchase",
        { _user_id: userId, _amount_cents: orderTotalCents },
      );
      if (canBuy == null) throw new Error("Unable to verify purchasing permissions");
      if (canBuy === false) {
        throw new Error("Your account is currently restricted from making purchases. Contact support.");
      }
    }

    // International detection: compare buyer's profile country with the
    // seller's Stripe Connect account country. If either is outside the
    // USA, apply the 4% international processing fee.
    const { data: buyerProfile } = await supabaseAdmin
      .from("profiles")
      .select("address_country,address_state,address_zip,address_line1,address_city")
      .eq("id", userId)
      .maybeSingle();
    // Sales tax follows each order's own delivery address (read with the server's rights; members cannot read these columns).
    const { data: shipRows, error: shipErr } = await supabaseAdmin.from("orders").select("id, ship_address, ship_city, ship_state, ship_zip, ship_country").in("id", orderIds).eq("buyer_id", userId);
    if (shipErr) throw new Error("Sales tax could not be worked out right now. Please try again in a moment; you have not been charged.");
    const shipById = new Map(((shipRows ?? []) as any[]).map((r) => [String(r.id), r]));
    const buyerCountry = ((buyerProfile as any)?.address_country || "US")
      .toString().toUpperCase().trim();
    const buyerState = ((buyerProfile as any)?.address_state || "")
      .toString().toUpperCase().trim() || null;
    const sellerCountry = ((sellerAcct as any)?.country || "US")
      .toString().toUpperCase().trim();
    const isInternational = buyerCountry !== sellerCountry &&
      (buyerCountry !== "US" || sellerCountry !== "US");

    // Enforce per-listing blocked_countries against the buyer's country.
    if (isInternational) {
      const orderListingIds = (orderRows as any[])
        .map((o) => o.listing_id).filter(Boolean);
      if (orderListingIds.length > 0) {
        const { data: listings } = await supabaseAdmin
          .from("listings")
          .select("id, blocked_countries, ships_internationally")
          .in("id", orderListingIds);
        for (const l of (listings as any[]) || []) {
          if (l.ships_internationally === false) {
            throw new Error("Seller does not ship this item internationally");
          }
          const blocked = (l.blocked_countries as string[] | null) || [];
          if (blocked.map((c) => c.toUpperCase()).includes(buyerCountry)) {
            throw new Error(`Seller does not ship to ${buyerCountry}`);
          }
        }
      }
    }

    // Quote tax before fee calculation: shipping, tax and buyer-paid insurance
    // belong in processing-fee gross-up, never in the platform-fee threshold.
    mark("checks");
    const orderTaxQuotes = await Promise.all((orderRows as any[]).map(async (o) => {
      const orderTotalCents = Math.round(Number(o.amount) * 100);
      const orderShippingCents = Math.round(Number(o.shipping_amount || 0) * 100);
      const orderItemCents = Math.max(0, orderTotalCents - orderShippingCents);
      const { requireVerifiedOrderDelivery } = await import("./addressCheck.server");
      await requireVerifiedOrderDelivery(shipById.get(String(o.id)), buyerProfile as any);
      const q = await quoteTax({
        itemCents: orderItemCents,
        shippingCents: orderShippingCents,
        ...taxAddress(shipById.get(String(o.id)), buyerProfile as any),
        sellerId: data.sellerId,
        environment: data.environment,
        orderRef: String(o.id),
        ...(controlledLive ? { controlledLive: true } : {}),
      });
      return { orderId: o.id, quote: q };
    }));
    mark("tax");
    const totalTaxCents = orderTaxQuotes.reduce((a, t) => a + t.quote.taxCents, 0);
    const totalTaxableCents = orderTaxQuotes.reduce((a, t) => a + t.quote.taxableSubtotalCents, 0);
    // Tax flows on TOP of buyerTotal and into application_fee_amount so the
    // marketplace receives the collected tax (facilitator model). Seller
    // payout is unaffected.
    const insuranceCents = orderRows.reduce((sum, order) => sum + (order.insurance_paid_by === "buyer" ? order.insurance_fee_cents : 0), 0);

    const liveRows = (orderRows as any[]).filter((o) => !!o.stream_id);
    // Marketplace buyer platform fee comes only from feePolicy (currently none; PB Store/Bazaar excluded).
    const nonLiveListingIds = (orderRows as any[]).filter((o) => !o.stream_id && o.listing_id).map((o) => o.listing_id);
    let allMarketplaceChannel = true;
    if (nonLiveListingIds.length > 0) {
      const { data: chRows } = await supabaseAdmin.from("listings").select("id, channel").in("id", nonLiveListingIds);
      allMarketplaceChannel = ((chRows ?? []) as any[]).every((l) => !l.channel || l.channel === "marketplace");
    }
    const marketplaceFeeCents = allMarketplaceChannel ? marketplaceBuyerPlatformFeeCents(subtotalCents) : 0;
    const isLiveCheckout = liveRows.length > 0 && liveRows.length === (orderRows as any[]).length;
    // Weekly tiered seller commission (5% first $500 / 8% above, ET week).
    const { liveTransactionIndex } = await import("@/lib/feePolicy.server");
    const { allocateOrderCommissions } = await import("@/lib/feePolicy.server");
    const itemCentsOf = (o: any) => Math.max(0, Math.round(Number(o.amount) * 100) - Math.round(Number(o.shipping_amount || 0) * 100));
    // Company retail never touches a staff member's weekly commission allowance.
    const rateByOrder = new Map<string, number>();
    const commissionByOrder = companyRetail ? new Map<string, number>() : await allocateOrderCommissions(
      supabaseAdmin, data.sellerId,
      [...(orderRows as any[])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).map((o) => ({ id: o.id, itemCents: itemCentsOf(o) })),
      mayPersistMarketplacePayment(data.environment, teamTestBackend(process.env)),
      undefined, rateByOrder,
    );
    const nextCommission = (orderId: string) => commissionByOrder.get(orderId) ?? 0;
    const fees = isLiveCheckout
      ? await (async () => {
          // One checkout = one payment per stream; the number is kept on the order as a record and decides no fee.
          const txIndex = new Map<string, number>();
          for (const streamId of Array.from(new Set(liveRows.map((o) => String(o.stream_id))))) {
            txIndex.set(streamId, await liveTransactionIndex(supabaseAdmin, userId, streamId));
          }
          const sortedLive = [...liveRows].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
          const parts = sortedLive.map((o) => {
            const feeIndex = txIndex.get(String(o.stream_id)) || 1;
            // This page cannot see the buyer's card type before payment, so the seller pays processing here
            // rather than charging a buyer line that may not be allowed. No Live platform fee.
            const mode = "seller_absorbed" as const;
            const itemCents = Math.max(0, Math.round(Number(o.amount) * 100) - Math.round(Number(o.shipping_amount || 0) * 100));
            return {
              orderId: o.id,
              feeIndex,
              feeAbsorbedBy: mode === "seller_absorbed" ? "seller" as const : "buyer" as const,
              fees: calculateFees(itemCents, {
                isInternational,
                commissionRate: rateByOrder.get(o.id) ?? trustedCommissionRate(o.commission_rate),
                commissionCentsOverride: nextCommission(o.id),
                platformFeeCentsOverride: 0,
                sellerAbsorbedFeeCentsOverride: 0,
                feeSplitMode: mode,
              }),
            };
          });
          const sum = (key: keyof ReturnType<typeof calculateFees>) => parts.reduce((a, p) => a + Number(p.fees[key] || 0), 0);
          return {
            subtotalCents: sum("subtotalCents"), platformFee: sum("platformFee"), sellerAbsorbedFee: sum("sellerAbsorbedFee"),
            intlFee: sum("intlFee"), commissionCents: sum("commissionCents"), commissionRate: TRUSTED_MARKETPLACE_COMMISSION_RATE,
            processingFee: sum("processingFee"), buyerProcessingFee: sum("buyerProcessingFee"), sellerProcessingFee: sum("sellerProcessingFee"),
            feeSplitMode: parts.some((p) => p.fees.feeSplitMode === "seller_absorbed") ? "seller_absorbed" as const : "buyer" as const,
            isInternational, applicationFee: sum("applicationFee"), sellerNet: sum("sellerNet"), buyerServiceFee: sum("platformFee"),
            buyerTotal: sum("buyerTotal"), liveParts: parts,
          };
        })()
      : calculateFees(subtotalCents, { isInternational, commissionRate: TRUSTED_MARKETPLACE_COMMISSION_RATE, commissionCentsOverride: Array.from(commissionByOrder.values()).reduce((a, b) => a + b, 0), platformFeeCentsOverride: marketplaceFeeCents, sellerAbsorbedFeeCentsOverride: 0, feeSplitMode: companyRetail ? "seller_absorbed" : marketplaceProcessingMode(data.environment, process.env[FEE_RULES_RELEASE_SETTING]), extraChargeCents: totalShippingCents + totalTaxCents + insuranceCents });

    const buyerChargeTotal = fees.buyerTotal + totalShippingCents + totalTaxCents + insuranceCents;
    const applicationFeeWithTax = fees.applicationFee + totalShippingCents + totalTaxCents + insuranceCents;
    if (controlledLive) {
      // Production testing: the database decides, one request at a time, whether this real payment fits the Owner's limits
      // (merchandise, whole checkout, tester's day, overall budget) and records it. Marketplace orders and Live Auction wins alike.
      const { reserveProductionTest } = await import("./productionTesting.server");
      const merchCents = (orderRows as any[]).reduce((sum, o) => sum + Math.max(0, Math.round(Number(o.amount) * 100) - Math.round(Number(o.shipping_amount || 0) * 100)), 0);
      const key = `ptest:${userId}:${[...orderIds].sort().join(",")}:${buyerChargeTotal}`;
      const reserved = await reserveProductionTest({ buyerId: userId, sellerId: data.sellerId, kind: liveRows.length > 0 ? "live_auction" : "marketplace", orderIds, merchCents, totalCents: buyerChargeTotal, key });
      if (!reserved.ok) throw new Error(reserved.message);
      productionTestKey = key;
    }

    // The itemized charge: its lines must add up to exactly what is charged, or the payment does not start.
    const { itemizedCharge, stripeLineItems } = await import("./checkoutBreakdown");
    const breakdown = itemizedCharge({
      itemsCents: fees.subtotalCents, shippingCents: totalShippingCents, taxCents: totalTaxCents, insuranceCents,
      platformFeeCents: fees.platformFee, intlFeeCents: fees.intlFee, processingFeeCents: Number((fees as any).buyerProcessingFee ?? 0),
    }, buyerChargeTotal);

    // Idempotency key bound to (buyer, sorted order ids, amount) — safe to retry.
    const idemKey = `pi:${userId}:${[...orderIds].sort().join(",")}:${buyerChargeTotal}`;
    mark("fees");
    // A payment service that does not answer is given up on quickly and reported, so the buyer can try again.
    const quick = { timeout: 20_000 };

    // Reuse the buyer's saved-card account only on real checkout. Stripe independently
    // checks ownership; test checkout never reads a production card identifier.
    let savedCustomerId: string | null = null;
    if (data.environment === "live") {
      const saved = await context.supabase.from("buyer_payment_methods")
        .select("stripe_customer_id").eq("user_id", userId)
        .order("is_default", { ascending: false }).order("created_at", { ascending: true }).order("id", { ascending: true })
        .limit(1).maybeSingle();
      if (saved.error) throw new Error("Saved cards could not be checked. Please try again.");
      savedCustomerId = saved.data?.stripe_customer_id ?? null;
    }
    const { data: userInfo } = await context.supabase.auth.getUser();
    const { marketplaceCustomer } = await import("./marketplaceCustomer.server");
    const customerId = await marketplaceCustomer(stripe, userId, userInfo.user?.email, data.environment, savedCustomerId);
    mark("customer");
    const sessionParams: import("stripe").default.Checkout.SessionCreateParams = {
      ui_mode: "embedded_page", mode: "payment", customer: customerId,
      ...marketplaceCheckoutOptions(),
      // Live pages expire after 30 minutes; retries below retain the FIRST page's expiry and key.
      // Coordinated win recovery remains off pending processor verification and Owner approval.
      ...((orderRows as any[]).some((o) => o.stream_id) ? { expires_at: Math.floor(Date.now() / 1000) + 30 * 60 + 30 } : {}),
      return_url: data.returnUrl,
      // One line per part of the charge, so the payment page shows the same breakdown as the order.
      line_items: stripeLineItems(breakdown, orderRows.map(o => o.title).join(", ")),
      payment_intent_data: {
        description: orderRows.map(o => o.title).join(", ").slice(0, 250),
        ...(data.environment === "live" && !companyRetail ? { application_fee_amount: applicationFeeWithTax, transfer_data: { destination: (sellerAcct as any).stripe_account_id } } : {}),
      metadata: {
        buyer_id: userId,
        seller_id: data.sellerId,
        order_id: orderIds[0] ?? "",
        order_ids: orderIds.join(","),
        subtotal_cents: String(fees.subtotalCents),
        shipping_cents: String(totalShippingCents),
        platform_fee_cents: String(fees.platformFee),
        commission_cents: String(fees.commissionCents),
        processing_fee_cents: String(fees.processingFee),
        buyer_processing_fee_cents: String((fees as any).buyerProcessingFee ?? fees.processingFee),
        seller_processing_fee_cents: String((fees as any).sellerProcessingFee ?? 0),
        fee_split_mode: String((fees as any).feeSplitMode ?? "buyer"),
        seller_payout_cents: String(companyRetail ? 0 : fees.sellerNet),
        company_retail: String(companyRetail),
        intl_fee_cents: String(fees.intlFee),
        is_international: String(isInternational),
        buyer_country: buyerCountry,
        seller_country: sellerCountry,
        buyer_service_fee_cents: String(fees.buyerServiceFee),
        tax_cents: String(totalTaxCents),
        taxable_subtotal_cents: String(totalTaxableCents),
        tax_provider: orderTaxQuotes[0]?.quote.provider ?? "none",
        tax_jurisdiction: orderTaxQuotes[0]?.quote.jurisdiction ?? "",
      },
      },
      metadata: { userId, buyer_id: userId, order_ids: orderIds.join(","), verification_only: String(data.environment === "sandbox"), ...(controlledLive ? { controlled_live_test: "true" } : {}) },
    };
    const sessionKey = `checkout:v3:${data.environment}:${idemKey}`;
    const { createLiveWinCheckout } = await import("./liveWinCheckoutRetry.server");
    const session = liveRows.length > 0
      ? await createLiveWinCheckout(stripe.checkout.sessions, sessionParams, sessionKey)
      : await stripe.checkout.sessions.create(sessionParams, { idempotencyKey: sessionKey, ...quick });
    mark("page");
    // Record who this payment page was made for, so the confirmation page can prove ownership before it
    // asks the payment service anything. A failed record never blocks the payment; the order still settles.
    {
      const { error: recordError } = await (supabaseAdmin as any).from("checkout_verification_sessions")
        .upsert({ session_id: session.id, user_id: userId, environment: data.environment }, { onConflict: "session_id", ignoreDuplicates: true });
      if (recordError) console.error("[checkout] confirmation record not saved", recordError.code ?? recordError.message);
    }
    productionTestKey = null; // the checkout exists and may be paid: its amount keeps counting
    const intentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;

    // Stamp the PI + computed commission/payout on every order in this group
    // so the webhook can reconcile and payout dashboards stay accurate.
    const taxByOrder = new Map(orderTaxQuotes.map((t) => [t.orderId, t.quote]));
    const liveParts = (fees as any).liveParts as Array<any> | undefined;
    if (mayPersistMarketplacePayment(data.environment, teamTestBackend(process.env)) && isLiveCheckout && liveParts?.length) {
      await Promise.all(liveParts.map((part) => {
        const tq = taxByOrder.get(part.orderId);
        return supabaseAdmin.from("orders").update({
          stripe_payment_intent_id: intentId,
          seller_stripe_account_id: (sellerAcct as any)?.stripe_account_id ?? null,
          idempotency_key: idemKey,
          commission_rate: part.fees.commissionRate,
          commission_amount: part.fees.commissionCents / 100,
          seller_payout_amount: part.fees.sellerNet / 100,
          final_charged_total_cents: Math.round(Number((orderRows as any[]).find((o) => o.id === part.orderId)?.amount || 0) * 100) + (tq?.taxCents ?? 0) + part.fees.buyerProcessingFee,
          platform_fee_cents: part.fees.platformFee,
          processing_fee_cents: part.fees.processingFee,
          buyer_processing_fee_cents: part.fees.buyerProcessingFee,
          seller_processing_fee_cents: part.fees.sellerProcessingFee,
          fee_split_mode: part.fees.feeSplitMode,
          fee_index: part.feeIndex,
          fee_absorbed_by: part.feeAbsorbedBy,
          tax_cents: tq?.taxCents ?? 0,
          taxable_subtotal_cents: tq?.taxableSubtotalCents ?? 0,
          tax_rate_bps: tq?.taxRateBps ?? 0,
          tax_jurisdiction: tq?.jurisdiction ?? null,
          tax_provider: tq?.provider ?? "none",
          tax_country: tq?.country ?? null,
          tax_state: tq?.state ?? null,
          tax_reconciliation_status: "pending",
          tax_reconciliation_details: {
            payment_intent_total_cents: buyerChargeTotal,
            order_tax_cents: tq?.taxCents ?? 0,
            order_shipping_cents: Math.round(Number((orderRows as any[]).find((o) => o.id === part.orderId)?.shipping_amount || 0) * 100),
          },
        }).eq("id", part.orderId).eq("buyer_id", userId).eq("seller_id", data.sellerId)
          .eq("payment_status", "awaiting_payment").not("status", "in", "(cancelled,canceled,refunded,closed)");
      }));
    } else if (mayPersistMarketplacePayment(data.environment, teamTestBackend(process.env))) {
      // Persist per-order tax even on non-live grouped checkouts.
      const firstOrderId = [...(orderRows as any[])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0]?.id;
      await Promise.all((orderRows as any[]).map((o) => {
        const tq = taxByOrder.get(o.id);
        const orderTotal = Math.round(Number(o.amount || 0) * 100);
        const orderShipping = Math.round(Number(o.shipping_amount || 0) * 100);
        const orderItem = Math.max(0, orderTotal - orderShipping);
        // Platform and processing fees are charged once per checkout and
        // recorded on the first order only, so grouped orders never double them.
        const isFirstOrder = o.id === firstOrderId;
        const orderFees = calculateFees(orderItem, {
          isInternational,
          commissionRate: companyRetail ? 0 : rateByOrder.get(o.id) ?? trustedCommissionRate(o.commission_rate),
          commissionCentsOverride: nextCommission(o.id),
          platformFeeCentsOverride: o.id === firstOrderId ? fees.platformFee : 0,
          sellerAbsorbedFeeCentsOverride: 0,
        });
        // Seller-paid processing (charged once per checkout, on the first order) comes out of that order's earnings,
        // so the test record adds up exactly like a real one: item = commission + seller earnings + seller-paid processing.
        const sellerPaidProcessing = fees.feeSplitMode === "seller_absorbed" && isFirstOrder
          ? Math.min(Number(fees.sellerProcessingFee ?? 0), Math.max(0, orderFees.sellerNet)) : 0;
        return supabaseAdmin.from("orders").update({
          stripe_payment_intent_id: intentId,
          seller_stripe_account_id: (sellerAcct as any)?.stripe_account_id ?? null,
          idempotency_key: idemKey,
          commission_rate: orderFees.commissionRate,
          commission_amount: orderFees.commissionCents / 100,
          seller_payout_amount: (orderFees.sellerNet - sellerPaidProcessing) / 100,
          // Processing is grossed up once on the whole charge; preserve the
          // international fee while stamping that processing fee only once.
          final_charged_total_cents: orderItem + orderFees.platformFee + orderFees.intlFee + orderShipping + (tq?.taxCents ?? 0) + (isFirstOrder ? fees.buyerProcessingFee : 0),
          platform_fee_cents: orderFees.platformFee,
          processing_fee_cents: isFirstOrder ? fees.processingFee : 0,
          buyer_processing_fee_cents: isFirstOrder ? fees.buyerProcessingFee : 0,
          seller_processing_fee_cents: fees.feeSplitMode === "seller_absorbed" ? sellerPaidProcessing : (isFirstOrder ? fees.sellerProcessingFee : 0),
          fee_split_mode: fees.feeSplitMode ?? orderFees.feeSplitMode,
          tax_cents: tq?.taxCents ?? 0,
          taxable_subtotal_cents: tq?.taxableSubtotalCents ?? 0,
          tax_rate_bps: tq?.taxRateBps ?? 0,
          tax_jurisdiction: tq?.jurisdiction ?? null,
          tax_provider: tq?.provider ?? "none",
          tax_country: tq?.country ?? null,
          tax_state: tq?.state ?? null,
          tax_reconciliation_status: "pending",
          tax_reconciliation_details: {
            payment_intent_total_cents: buyerChargeTotal,
            order_total_cents: orderTotal,
            order_item_cents: orderItem,
            order_shipping_cents: orderShipping,
            order_tax_cents: tq?.taxCents ?? 0,
          },
          // PB Store: the company keeps the sale; nothing is recorded for the staff member who posted it.
          ...(companyRetail ? COMPANY_RETAIL_ORDER_ACCOUNTING : {}),
        }).eq("id", o.id).eq("buyer_id", userId).eq("seller_id", data.sellerId)
          .eq("payment_status", "awaiting_payment").not("status", "in", "(cancelled,canceled,refunded,closed)");
      }));
    }

    mark("saved");
    console.log("[checkout] payment form opened", data.environment, marks.join(" "));
    return {
      clientSecret: session.client_secret,
      sessionId: session.id,
      test: data.environment === "sandbox",
      breakdown,
      shippingCents: totalShippingCents,
      insuranceCents,
      ...fees,
      taxCents: totalTaxCents,
      taxableSubtotalCents: totalTaxableCents,
      buyerTotal: buyerChargeTotal,
      applicationFee: applicationFeeWithTax,
    };
    } catch (error) {
      if (productionTestKey) { const { releaseProductionTest } = await import("./productionTesting.server"); await releaseProductionTest(productionTestKey, "checkout did not open"); }
      console.error("[checkout] payment form did not open", data.environment, `after=${Date.now() - startedAt}ms`, marks.join(" "), getStripeErrorMessage(error));
      return { error: getStripeErrorMessage(error) };
    }
  });

/**
 * Create a PaymentIntent for a viewer tip on a live stream.
 * Buyer pays subtotal + service fee; platform takes 5%; rest goes to streamer via Connect.
 */
export const createStreamTipPaymentIntent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { streamId: string; amountCents: number; message?: string }) => {
    if (!data.streamId) throw new Error("streamId required");
    const amountProblem = tipAmountProblem(data.amountCents);
    if (amountProblem) throw new Error(amountProblem);
    if (data.message && data.message.length > 200) throw new Error("Message too long");
    return data;
  })
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const stripe = getStripe();

    const { data: stream } = await supabaseAdmin
      .from("live_streams")
      .select("seller_id, is_private")
      .eq("id", data.streamId)
      .maybeSingle();
    if (!stream) throw new Error("Stream not found");
    const sellerId = (stream as any).seller_id as string;
    if (sellerId === userId) throw new Error("You can't tip yourself");
    // Private shows: only an admitted co-host may tip, the same audience allowed to watch. Outsiders get the
    // same answer as for a show that does not exist, before any tip record or payment is created.
    if ((stream as { is_private?: boolean | null }).is_private === true) {
      const [part, invite, request] = await Promise.all([
        supabaseAdmin.from("stream_collab_participants").select("id").eq("stream_id", data.streamId).eq("user_id", userId).limit(1),
        supabaseAdmin.from("stream_collab_invites").select("id").eq("stream_id", data.streamId).eq("host_id", sellerId).eq("invitee_id", userId).eq("status", "accepted").limit(1),
        supabaseAdmin.from("stream_collab_join_requests").select("id").eq("stream_id", data.streamId).eq("host_id", sellerId).eq("requester_id", userId).eq("status", "accepted").limit(1),
      ]);
      if (part.error || invite.error || request.error) throw new Error("Tips are unavailable right now. Please try again.");
      if (!privateShowTipAllowed(!!part.data?.length, !!invite.data?.length, !!request.data?.length)) throw new Error("Stream not found");
    }

    const { data: sellerAcct } = await supabaseAdmin
      .from("stripe_accounts")
      .select("stripe_account_id, charges_enabled")
      .eq("seller_id", sellerId)
      .maybeSingle();
    if (!sellerAcct || !(sellerAcct as any).charges_enabled) {
      throw new Error("Streamer is not ready to accept tips");
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("username")
      .eq("id", userId)
      .maybeSingle();
    await verifyConnectOwner(stripe, (sellerAcct as any).stripe_account_id, sellerId);
    const buyerUsername = (profile as any)?.username ?? "viewer";

    const fees = calculateTipFees(data.amountCents);

    // Insert pending tip row with computed platform fee + streamer payout.
    const { data: tipRow, error: tipErr } = await supabaseAdmin
      .from("stream_tips")
      .insert({
        stream_id: data.streamId,
        seller_id: sellerId,
        buyer_id: userId,
        buyer_username: buyerUsername,
        amount: data.amountCents / 100,
        platform_fee: fees.platformFee / 100,
        streamer_payout: fees.streamerPayout / 100,
        message: data.message || null,
        status: "pending",
      })
      .select("id")
      .single();
    if (tipErr || !tipRow) throw new Error(tipErr?.message ?? "Failed to record tip");

    const intent = await stripe.paymentIntents.create({
      amount: fees.buyerTotal,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      application_fee_amount: fees.platformFee,
      transfer_data: { destination: (sellerAcct as any).stripe_account_id },
      metadata: {
        kind: "stream_tip",
        tip_id: (tipRow as any).id,
        stream_id: data.streamId,
        buyer_id: userId,
        seller_id: sellerId,
        buyer_username: buyerUsername,
        tip_amount_cents: String(data.amountCents),
        platform_fee_cents: String(fees.platformFee),
        streamer_payout_cents: String(fees.streamerPayout),
      },
    });

    await supabaseAdmin
      .from("stream_tips")
      .update({ stripe_payment_intent_id: intent.id })
      .eq("id", (tipRow as any).id);

    return {
      clientSecret: intent.client_secret,
      paymentIntentId: intent.id,
      tipId: (tipRow as any).id,
      ...fees,
    };
  });

/**
 * Create a PaymentIntent for a viewer "promotion" — pays to boost a live
 * stream's discoverability. Same Connect split as tips, but recorded in
 * stream_promotions and (on webhook) increments the stream's promotion_score.
 *
 * Anti-spam: 30s cooldown per (user, stream) on pending+paid promotions.
 */
export const createStreamPromotionPaymentIntent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { streamId: string; amountCents: number; message?: string }) => {
    if (!data.streamId) throw new Error("streamId required");
    if (!Number.isFinite(data.amountCents) || data.amountCents < 100) {
      throw new Error("Minimum promotion is $1");
    }
    if (data.amountCents > 50000) throw new Error("Maximum promotion is $500");
    if (!Number.isInteger(data.amountCents)) throw new Error("Invalid promotion amount");
    if (!isPromotionPackage(data.amountCents)) throw new Error("Choose one of the promotion packages");
    if (data.message && data.message.length > 140) throw new Error("Message too long");
    return data;
  })
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const stripe = getStripe();

    const { data: stream } = await supabaseAdmin
      .from("live_streams")
      .select("seller_id, promotions_enabled, promotion_min_amount, is_private")
      .eq("id", data.streamId)
      .maybeSingle();
    // Private broadcasts are never promotable, and answer exactly like a stream that does not exist.
    if (!stream || (stream as { is_private?: boolean | null }).is_private === true) throw new Error("Stream not found");
    const s = stream as any;
    if (s.promotions_enabled === false) throw new Error("Host has disabled promotions");
    const minCents = Math.round(Number(s.promotion_min_amount || 1) * 100);
    if (data.amountCents < minCents) {
      throw new Error(`Minimum promotion on this stream is $${(minCents / 100).toFixed(2)}`);
    }
    const sellerId = s.seller_id as string;
    if (sellerId === userId) throw new Error("You can't promote your own stream");

    // Cooldown: 30s between attempts per (user, stream)
    const cutoff = new Date(Date.now() - 30_000).toISOString();
    const { data: recent } = await supabaseAdmin
      .from("stream_promotions")
      .select("id, created_at")
      .eq("stream_id", data.streamId)
      .eq("promoter_id", userId)
      .gte("created_at", cutoff)
      .limit(1);
    if (recent && recent.length > 0) {
      throw new Error("Please wait a few seconds before promoting again");
    }

    // Promotions are PLATFORM revenue (advertising). They do NOT go to the
    // streamer's Connect account — no transfer_data/destination here.
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("username")
      .eq("id", userId)
      .maybeSingle();
    const promoterUsername = (profile as any)?.username ?? "viewer";

    const durationSeconds = promotionDurationSeconds(data.amountCents);

    const { data: promoRow, error: promoErr } = await supabaseAdmin
      .from("stream_promotions")
      .insert({
        stream_id: data.streamId,
        promoter_id: userId,
        promoter_username: promoterUsername,
        amount: data.amountCents / 100,
        duration_seconds: durationSeconds,
        message: data.message || null,
        status: "pending",
      })
      .select("id")
      .single();
    if (promoErr || !promoRow) throw new Error(promoErr?.message ?? "Failed to record promotion");

    // Buyer pays exactly the promotion amount; entire amount stays on the
    // platform Stripe account (no application_fee_amount, no transfer_data).
    const intent = await stripe.paymentIntents.create({
      amount: data.amountCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      metadata: {
        kind: "stream_promotion",
        promotion_id: (promoRow as any).id,
        stream_id: data.streamId,
        buyer_id: userId,
        seller_id: sellerId,
        promoter_username: promoterUsername,
        amount_cents: String(data.amountCents),
        duration_seconds: String(durationSeconds),
      },
    });

    await supabaseAdmin
      .from("stream_promotions")
      .update({ stripe_payment_intent_id: intent.id })
      .eq("id", (promoRow as any).id);

    return {
      clientSecret: intent.client_secret,
      paymentIntentId: intent.id,
      promotionId: (promoRow as any).id,
      durationSeconds,
      subtotalCents: data.amountCents,
      platformFee: data.amountCents,
      buyerServiceFee: 0,
      buyerTotal: data.amountCents,
    };
  });

/**
 * Host updates promotion settings on their own stream.
 */
export const updateStreamPromotionSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { streamId: string; enabled?: boolean; minAmount?: number }) => {
    if (!data.streamId) throw new Error("streamId required");
    if (data.minAmount !== undefined && (!Number.isFinite(data.minAmount) || data.minAmount < 1 || data.minAmount > 100)) {
      throw new Error("Min amount must be $1–$100");
    }
    return data;
  })
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: stream } = await supabaseAdmin
      .from("live_streams")
      .select("seller_id")
      .eq("id", data.streamId)
      .maybeSingle();
    if (!stream || (stream as any).seller_id !== userId) throw new Error("Not your stream");

    const patch: any = {};
    if (data.enabled !== undefined) patch.promotions_enabled = data.enabled;
    if (data.minAmount !== undefined) patch.promotion_min_amount = data.minAmount;
    if (Object.keys(patch).length === 0) return { ok: true };

    const { error } = await supabaseAdmin
      .from("live_streams")
      .update(patch)
      .eq("id", data.streamId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Create a Stripe Express dashboard login link for the seller so they can
 * update bank account, tax info, payout schedule, etc. after onboarding.
 */
export const createConnectLoginLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const env = currentConnectEnv();
    await assertCurrentPaymentActor(context.supabase, userId);
    const stripe = connectStripe(env);
    const { data: row } = await (supabaseAdmin as any)
      .from(connectTable(env))
      .select("stripe_account_id")
      .eq("seller_id", userId)
      .maybeSingle();
    if (!row) throw new Error("No Stripe account connected yet");
    await verifyConnectOwner(stripe, (row as any).stripe_account_id, userId);
    await assertCurrentPaymentActor(context.supabase, userId);
    // The Express dashboard can change the bank or card that receives payouts, so it needs the same fresh
    // authenticator check as "Update account details". Checked here, not only on the button.
    await assertPayoutStepUp((context as any).claims, userId, supabaseAdmin);
    const link = await stripe.accounts.createLoginLink((row as any).stripe_account_id);
    await recordPayoutSettingsOpened(supabaseAdmin, userId, env, "bank_and_payouts");
    return { url: link.url };
  });

/** Audit record and a notice to the seller's own account each time their payout settings are opened. Never blocks the action. */
async function recordPayoutSettingsOpened(admin: any, userId: string, env: string, what: "bank_and_payouts" | "account_details") {
  try {
    await admin.from("account_audit_log").insert({ subject_user_id: userId, actor_user_id: userId, event_type: "admin_note", severity: "info", summary: "Seller opened their own payout settings after two-step verification", details: { what, environment: env } });
    if (env === "live") await admin.rpc("notify_user", { _user_id: userId, _type: "security", _category: "account", _body: "Your bank and payout settings were opened from your account after two-step verification. If this was not you, change your password now and contact support.", _link: "/payouts" });
    // Also by email, to the address already on the account, so the owner hears about it even when not in the app.
    if (env === "live") await (await import("./eventEmails.server")).sendEventEmail(admin, userId, "security_alert", { eventId: `payout-settings-opened-${what}-${new Date().toISOString().slice(0, 13)}`, headline: "Your bank and payout settings were opened", detail: "Someone signed in to your account, passed two-step verification and opened the screen where the payout bank or card can be changed. If this was you, nothing else is needed.", path: "/payouts" });
  } catch (e) { console.error("[connect] payout settings audit failed", (e as Error)?.message); }
}

/**
 * The seller's own payout destination, masked: bank name or card brand and the last four digits only. Read from the
 * payment provider for the signed-in seller; nobody else's account can be asked for.
 */
export const getMyPayoutDestination = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const env = currentConnectEnv();
    const { data: row } = await (supabaseAdmin as any).from(connectTable(env)).select("stripe_account_id").eq("seller_id", userId).maybeSingle();
    if (!row) return { state: "none" as const };
    try {
      const stripe = connectStripe(env);
      const account: any = await stripe.accounts.retrieve((row as any).stripe_account_id);
      if (account?.metadata?.["seller_id"] !== userId) return { state: "unavailable" as const };
      return { state: "ok" as const, ...describePayoutDestination(account) };
    } catch { return { state: "unavailable" as const }; }
  });

/**
 * Create an "account_update" link so the seller can edit existing details
 * (bank account, address, etc.) via Stripe's hosted onboarding flow.
 */
export const createConnectUpdateLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { returnUrl: string; refreshUrl: string }) => {
    if (!data.returnUrl || !data.refreshUrl) throw new Error("Missing URLs");
    return data;
  })
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const env = currentConnectEnv();
    assertAppReturnUrls(data, env === "test");
    await assertPayoutStepUp((context as any).claims, userId, supabaseAdmin);
    await assertCurrentPaymentActor(context.supabase, userId);
    const stripe = connectStripe(env);
    const { data: row } = await (supabaseAdmin as any)
      .from(connectTable(env))
      .select("stripe_account_id")
      .eq("seller_id", userId)
      .maybeSingle();
    if (!row) throw new Error("No Stripe account connected yet");
    const accountId = (row as any).stripe_account_id;
    await verifyConnectOwner(stripe, accountId, userId);
    const makeLink = async (type: "account_update" | "account_onboarding") => {
      await assertCurrentPaymentActor(context.supabase, userId);
      return stripe.accountLinks.create({
        account: accountId,
        return_url: data.returnUrl,
        refresh_url: data.refreshUrl,
        type,
      });
    };
    let link;
    try {
      link = await makeLink("account_update");
    } catch (e: any) {
      // Stripe rejects account_update until onboarding is complete.
      // Fall back to account_onboarding so the seller can finish setup.
      if (String(e?.message ?? "").includes("account_onboarding")) {
        link = await makeLink("account_onboarding");
      } else {
        throw e;
      }
    }
    await recordPayoutSettingsOpened(supabaseAdmin, userId, env, "account_details");
    return { url: link.url };
  });

/**
 * Admin-only: create a login link for any seller so support can help them
 * update payout info, view balances, etc.
 */
export const adminCreateConnectLoginLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { sellerId: string }) => {
    if (!data.sellerId) throw new Error("sellerId required");
    return data;
  })
  .handler(async ({ data, context }) => {
    // Staff can no longer open a seller's bank and payout settings: that screen can change where a seller's money
    // goes, so only the seller, after their own two-step verification, may open it. The attempt is recorded.
    const { userId } = context;
    if (currentConnectEnv() !== "live") throw new Error("Live seller dashboard access is disabled in preview.");
    const { data: roles, error: roleError } = await context.supabase.from("user_roles").select("role").eq("user_id", userId).in("role", ["admin", "owner"]);
    if (roleError || !roles || roles.length === 0) throw new Error("Admin only");
    await assertCurrentPaymentActor(context.supabase, userId, true);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("admin_action_log").insert({ admin_id: context.userId, action: "seller_payout_settings_refused", target_table: "profiles", target_id: data.sellerId, subject_user_id: data.sellerId, reason: "Staff access to a seller's bank and payout settings is closed" }).then(() => null, () => null);
    throw new Error("Staff cannot open a seller's bank and payout settings. Only the seller can change where their money goes.");
  });
