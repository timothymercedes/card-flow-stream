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
    const { buildTaxCenter, taxCenterCsv, taxPayments } = await import("./tax/taxCenter");
    const { readTaxSales, TAX_ALL_FROM, TAX_ALL_TO } = await import("./tax/taxCenterRead.server");
    const db = supabaseAdmin as any;
    const from = Date.parse(`${data.year}-01-01T00:00:00Z`), to = Date.parse(`${data.year + 1}-01-01T00:00:00Z`);
    // Every year is read once: the year's figures are a part of it, and payments to states are compared with all tax ever held.
    const [{ sales, unread, truncated }, register, history] = await Promise.all([
      readTaxSales(db, TAX_ALL_FROM, TAX_ALL_TO),
      db.from("tax_state_register").select("code,name,remitted_cents").order("code"),
      db.from("tax_state_register_history").select("id,code,changed_at,before,after").order("id", { ascending: false }).limit(300),
    ]);
    const center = buildTaxCenter(sales.filter((s) => s.paidAtMs >= from && s.paidAtMs < to));
    const paid = taxPayments(buildTaxCenter(sales).states, ((register.data ?? []) as any[]).map((r) => ({ code: String(r.code), name: String(r.name), remittedCents: Number(r.remitted_cents ?? 0) })));
    const recorded = ((history.data ?? []) as any[])
      .map((h) => ({ id: Number(h.id), code: String(h.code), at: String(h.changed_at), changeCents: Number(h.after?.remitted_cents ?? 0) - Number(h.before?.remitted_cents ?? 0) }))
      .filter((h) => h.changeCents !== 0).slice(0, 50);
    const payments = { ...paid, read: !register.error && (register.data ?? []).length > 0, recorded, recordedRead: !history.error };
    return { year: data.year, truncated, unread, ...center, payments, csv: taxCenterCsv(center.rows, data.year) };
  });
