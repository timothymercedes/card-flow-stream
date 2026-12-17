import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sellerTaxFormDecision, summarizeTaxHeld, type PaidOrderRow } from "@/lib/tax/taxScreens";
import { validateTaxIdentity } from "@/lib/tax/stage3/sellerTaxIdentity";
import { summarize1099K } from "@/lib/tax/stage3/form1099k";
import { build1099KExport, type IdentityOnFile } from "@/lib/tax/stage3/form1099kExport";

const missingTable = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204");

/** What the seller's tax form screen shows: whether it is open, and the form already on file (last 4 digits only). */
export const getSellerTaxFormStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).from("seller_tax_identities")
      .select("tax_classification,tin_type,tin_last4,status,certified_at").eq("seller_id", context.userId).maybeSingle();
    const decision = sellerTaxFormDecision({ released: process.env["TAX_STAGE3_RELEASED"], storageReady: !missingTable(error), handOffReady: false });
    return {
      open: decision.open, notice: decision.notice,
      onFile: data ? { classification: String(data.tax_classification), tinType: String(data.tin_type), last4: String(data.tin_last4), status: String(data.status), certifiedAt: String(data.certified_at) } : null,
    };
  });

/** Checks the form. Saves nothing until tax forms are released and the tax ID hand-off to Stripe exists. */
export const submitSellerTaxForm = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    legalName: z.string().max(200), businessName: z.string().max(200).optional(),
    taxClassification: z.string().max(40), tinType: z.string().max(10), tin: z.string().max(20),
    addressState: z.string().max(10), addressPostalCode: z.string().max(12), certified: z.boolean(),
  }).parse(d))
  .handler(async ({ data }) => {
    const checked = validateTaxIdentity({ ...data, businessName: data.businessName ?? null } as never);
    if (!checked.ok) return { ok: false as const, saved: false as const, errors: checked.errors };
    const decision = sellerTaxFormDecision({ released: process.env["TAX_STAGE3_RELEASED"], storageReady: false, handOffReady: false });
    // The full number is dropped here: it is never stored, logged or returned.
    return { ok: true as const, saved: false as const, notice: decision.notice, wouldKeep: { ...checked.record } };
  });

/** Owner only: tax held by state and the yearly 1099-K worksheet. Reads only; changes nothing. */
export const getOwnerTaxOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ year: z.number().int().min(2024).max(2100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: isOwner, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (roleError || isOwner !== true) throw new Error("forbidden: owner role required");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const from = `${data.year}-01-01T00:00:00Z`, to = `${data.year + 1}-01-01T00:00:00Z`;
    const rows: PaidOrderRow[] = [];
    let truncated = false;
    for (let page = 0; ; page++) {
      if (page >= 20) { truncated = true; break; }
      const { data: batch, error } = await (supabaseAdmin as any).from("orders")
        .select("seller_id,amount,tax_cents,refunded_tax_cents,tax_state,tax_provider,paid_at")
        .not("paid_at", "is", null).gte("paid_at", from).lt("paid_at", to).order("paid_at").range(page * 1000, page * 1000 + 999);
      if (error) throw new Error("Orders could not be read");
      rows.push(...((batch ?? []) as PaidOrderRow[]));
      if ((batch ?? []).length < 1000) break;
    }
    const sellerIds = [...new Set(rows.map((r) => r.seller_id).filter((x): x is string => !!x))];
    const states = new Map<string, string>();
    for (let i = 0; i < sellerIds.length; i += 200) {
      const { data: ps } = await (supabaseAdmin as any).from("profiles").select("id,address_state").in("id", sellerIds.slice(i, i + 200));
      for (const p of ps ?? []) if (p.address_state) states.set(String(p.id), String(p.address_state));
    }
    const idRes = await (supabaseAdmin as any).from("seller_tax_identities").select("seller_id,legal_name,tin_type,tin_last4,status").limit(5000);
    const storageReady = !missingTable(idRes.error);
    const identities: IdentityOnFile[] = ((idRes.data ?? []) as any[]).map((i) => ({ sellerId: String(i.seller_id), legalName: String(i.legal_name), tinType: String(i.tin_type), tinLast4: String(i.tin_last4), verified: i.status === "verified" }));
    const summary = summarize1099K(rows.filter((r) => r.seller_id).map((r) => ({ sellerId: r.seller_id!, grossCents: Math.round(Number(r.amount || 0) * 100), paidAt: String(r.paid_at), sellerState: states.get(r.seller_id!) ?? null, environment: "live" as const })), data.year);
    const exp = build1099KExport(summary, identities);
    return {
      year: data.year, truncated, storageReady, released: process.env["TAX_STAGE3_RELEASED"] === "true",
      taxHeld: summarizeTaxHeld(rows),
      forms: { ...exp.totals, missingIdentity: exp.missingIdentity.length, unverifiedIdentity: exp.unverifiedIdentity.length, onFile: identities.length },
      csv: exp.csv,
    };
  });

/** Owner only: whether controlled live-money testing is possible and what Stripe's tax setup looks like. Reads only. */
export const getLiveTestReadiness = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isOwner, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (error || isOwner !== true) throw new Error("forbidden: owner role required");
    const { liveTestReadiness } = await import("./liveTestReadiness.server");
    return liveTestReadiness(process.env);
  });

/** Owner only: the Tax Center. Sales tax collected, refunded and held per division, state and jurisdiction. Reads only; changes nothing. */
export const getOwnerTaxCenter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ year: z.number().int().min(2024).max(2100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: isOwner, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (roleError || isOwner !== true) throw new Error("forbidden: owner role required");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { buildTaxCenter, taxCenterCsv } = await import("./tax/taxCenter");
    const db = supabaseAdmin as any;
    const from = `${data.year}-01-01T00:00:00Z`, to = `${data.year + 1}-01-01T00:00:00Z`;
    const cents = (v: unknown) => Math.round(Number(v ?? 0));
    const unread: string[] = [];
    let truncated = false;
    async function pages(label: string, table: string, columns: string, key: string, filter: (q: any) => any): Promise<any[]> {
      const out: any[] = [];
      for (let page = 0; ; page++) {
        if (page >= 20) { truncated = true; break; }
        const { data: batch, error } = await filter(db.from(table).select(columns)).gte("paid_at", from).lt("paid_at", to).order("paid_at").order(key).range(page * 1000, page * 1000 + 999);
        if (error) { unread.push(label); return []; }
        out.push(...(batch ?? []));
        if ((batch ?? []).length < 1000) break;
      }
      return out;
    }
    const [orders, bazaar, pickups] = await Promise.all([
      pages("Marketplace, Live Auctions and PB Store", "orders", "id,amount,tax_cents,refunded_tax_cents,tax_state,tax_jurisdiction,tax_provider,stream_id,company_retail,paid_at", "id", (q) => q.not("paid_at", "is", null)),
      pages("PB Bazaar", "bazaar_orders", "id,environment,subtotal_cents,shipping_cents,tax_cents,tax_state,tax_jurisdiction,tax_provider,paid_at", "id", (q) => q.not("paid_at", "is", null)),
      pages("Local Pickup", "pickup_checkouts", "order_id,environment,merchandise_cents,tax_cents,refunded_tax_cents,tax_jurisdiction,paid_at", "order_id", (q) => q.not("paid_at", "is", null)),
    ]);
    const stateOf = (j: unknown) => /^US-([A-Z]{2})/.exec(String(j ?? ""))?.[1] ?? null;
    const center = buildTaxCenter([
      ...orders.map((o) => ({ division: o.company_retail ? "pb_store" as const : o.stream_id ? "live" as const : "marketplace" as const, test: false, saleCents: cents(Number(o.amount) * 100), taxCents: cents(o.tax_cents), refundedTaxCents: cents(o.refunded_tax_cents), state: o.tax_state ?? null, jurisdiction: o.tax_jurisdiction ?? null, provider: o.tax_provider ?? null })),
      ...bazaar.map((o) => ({ division: "pb_bazaar" as const, test: o.environment !== "live" && o.environment !== "production", saleCents: cents(o.subtotal_cents) + cents(o.shipping_cents), taxCents: cents(o.tax_cents), refundedTaxCents: null, state: o.tax_state ?? null, jurisdiction: o.tax_jurisdiction ?? null, provider: o.tax_provider ?? null })),
      ...pickups.map((o) => ({ division: "local_pickup" as const, test: o.environment !== "live" && o.environment !== "production", saleCents: cents(o.merchandise_cents), taxCents: cents(o.tax_cents), refundedTaxCents: cents(o.refunded_tax_cents), state: stateOf(o.tax_jurisdiction), jurisdiction: o.tax_jurisdiction ?? null, provider: "stripe_tax" })),
    ]);
    return { year: data.year, truncated, unread, ...center, csv: taxCenterCsv(center.rows, data.year) };
  });
