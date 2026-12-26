import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { TAX_REGISTER_STATUSES } from "@/lib/tax/taxRegister";
import { collapseTaxDecisions } from "@/lib/tax/taxDecisionList";
import { bulkChangeProblem, bulkPatch, reviewStripeRegistrations } from "@/lib/tax/taxRegisterReview";
import { buildTaxCenter, taxPaymentProblem } from "@/lib/tax/taxCenter";

/** Owner only (the database refuses everyone else): the state register, 12-month sales against thresholds, recent tax decisions. Reads only. */
export const getOwnerTaxRegister = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase as any;
    const [progress, register, decisions] = await Promise.all([
      db.rpc("owner_tax_nexus_progress"),
      db.from("tax_state_register").select("code,name,kind,status,reason,registered_on,stripe_registration_id,nexus_sales_cents,nexus_transactions,warn_at_pct,filing_frequency,next_filing_due,remitted_cents,reviewed_at").order("code"),
      db.from("tax_checkout_decisions").select("id,decided_at,code,action,reason,order_ref,environment").order("decided_at", { ascending: false }).order("id", { ascending: false }).limit(300),
    ]);
    if (progress.error || register.error || !register.data?.length) return { ok: false as const };
    const byCode = new Map<string, any>((progress.data ?? []).map((p: any) => [p.code, p]));
    // Reached only by the Owner: the database refused everyone else above.
    const { liveStripeRegistrations } = await import("@/lib/tax/taxRegisterSync.server");
    const stripe = await liveStripeRegistrations();
    return {
      ok: true as const,
      stripe: stripe.ok
        ? { ok: true as const, registrations: stripe.regs, ...reviewStripeRegistrations((register.data as any[]).map((r) => ({ code: String(r.code), status: String(r.status), registeredOn: r.registered_on ?? null, stripeRegistrationId: r.stripe_registration_id ?? null })), stripe.regs) }
        : { ok: false as const },
      decisionsRead: !decisions.error,
      rows: (register.data as any[]).map((r) => {
        const p = byCode.get(r.code);
        return {
          code: String(r.code), name: String(r.name), kind: String(r.kind), status: String(r.status), reason: (r.reason ?? null) as string | null,
          registeredOn: (r.registered_on ?? null) as string | null, stripeRegistrationId: (r.stripe_registration_id ?? null) as string | null,
          nexusSalesCents: r.nexus_sales_cents == null ? null : Number(r.nexus_sales_cents), nexusTransactions: r.nexus_transactions == null ? null : Number(r.nexus_transactions),
          warnAtPct: Number(r.warn_at_pct), filingFrequency: (r.filing_frequency ?? null) as string | null, nextFilingDue: (r.next_filing_due ?? null) as string | null,
          remittedCents: Number(r.remitted_cents ?? 0), reviewedAt: (r.reviewed_at ?? null) as string | null,
          salesCents: Number(p?.sales_cents ?? 0), transactions: Number(p?.transactions ?? 0), taxCollectedCents: Number(p?.tax_collected_cents ?? 0),
          pctOfThreshold: p?.pct_of_threshold == null ? null : Number(p.pct_of_threshold), alert: String(p?.alert ?? "threshold_not_set"),
        };
      }),
      decisions: collapseTaxDecisions(((decisions.data ?? []) as any[]).map((d) => ({ id: Number(d.id), at: String(d.decided_at), code: (d.code ?? null) as string | null, action: String(d.action), reason: String(d.reason), orderRef: (d.order_ref ?? null) as string | null, test: d.environment !== "live" }))),
    };
  });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const registerInput = z.object({
  code: z.string().regex(/^[A-Za-z]{2}$/),
  status: z.enum(TAX_REGISTER_STATUSES),
  reason: z.string().trim().max(500).nullable(),
  registeredOn: day, stripeRegistrationId: z.string().trim().max(120).nullable(),
  nexusSalesCents: z.number().int().positive().max(100_000_000_00).nullable(), nexusTransactions: z.number().int().positive().max(10_000_000).nullable(),
  warnAtPct: z.number().int().min(1).max(100),
  filingFrequency: z.enum(["monthly", "quarterly", "annual"]).nullable(), nextFilingDue: day,
  remittedCents: z.number().int().min(0).max(100_000_000_00),
});

/** Owner only: change one jurisdiction. The database checks the Owner, the required reason and date, and keeps the history. */
export const setOwnerTaxRegister = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => registerInput.parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await (context.supabase as any).rpc("owner_tax_register_set", {
      _code: data.code.toUpperCase(),
      _patch: {
        status: data.status, reason: data.reason, registered_on: data.registeredOn, stripe_registration_id: data.stripeRegistrationId,
        nexus_sales_cents: data.nexusSalesCents, nexus_transactions: data.nexusTransactions, warn_at_pct: data.warnAtPct,
        filing_frequency: data.filingFrequency, next_filing_due: data.nextFilingDue, remitted_cents: data.remittedCents,
      },
    });
    if (!error) return { ok: true as const };
    const m = String(error.message ?? "");
    return { ok: false as const, message: m.includes("Only the Owner") ? "Only the Owner can change the tax register."
      : m.includes("tax_state_register_reason") ? "Write a reason of at least 10 characters for this status."
      : m.includes("tax_state_register_registered") ? "Enter the registration date for a registered state."
      : "The change could not be saved. Nothing was changed." };
  });

const refusal = (m: string) => m.includes("Only the Owner") ? "Only the Owner can change the tax register."
  : m.includes("tax_state_register_reason") ? "Write a reason of at least 10 characters for this status."
  : m.includes("tax_state_register_registered") ? "Enter the registration date for a registered state."
  : "The change could not be saved.";

const bulkInput = z.object({
  codes: z.array(z.string().regex(/^[A-Za-z]{2}$/)).min(1).max(56),
  change: z.object({
    status: z.enum(TAX_REGISTER_STATUSES).optional(), reason: z.string().trim().max(500).nullable().optional(),
    nexusSalesCents: z.number().int().positive().max(100_000_000_00).nullable().optional(), nexusTransactions: z.number().int().positive().max(10_000_000).nullable().optional(),
    warnAtPct: z.number().int().min(1).max(100).optional(),
  }),
});

/** Owner only: one change for many jurisdictions. Each state goes through the same database rule and gets its own history line. */
export const bulkSetOwnerTaxRegister = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => bulkInput.parse(d))
  .handler(async ({ data, context }) => {
    const codes = [...new Set(data.codes.map((c) => c.toUpperCase()))];
    const change = Object.fromEntries(Object.entries(data.change).filter(([, v]) => v !== undefined));
    const problem = bulkChangeProblem(change, codes.length);
    if (problem) return { ok: false as const, message: problem, saved: [] as string[], failed: [] as string[] };
    const patch = bulkPatch(change), saved: string[] = [], failed: string[] = [];
    let message = "";
    for (const code of codes) {
      const { error } = await (context.supabase as any).rpc("owner_tax_register_set", { _code: code, _patch: patch });
      if (error) { failed.push(code); message ||= refusal(String(error.message ?? "")); if (message.startsWith("Only the Owner")) break; } else saved.push(code);
    }
    return failed.length ? { ok: false as const, message, saved, failed } : { ok: true as const, saved, failed };
  });

/** Owner only: records as registered the states the real Stripe account is actively collecting in. Stripe is re-read here; nothing is taken from the browser. */
export const recordStripeTaxRegistrations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase as any;
    const { data: isOwner, error: roleError } = await db.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (roleError || isOwner !== true) return { ok: false as const, message: "Only the Owner can change the tax register.", saved: [] as string[] };
    const register = await db.from("tax_state_register").select("code,status,registered_on,stripe_registration_id");
    const { liveStripeRegistrations } = await import("@/lib/tax/taxRegisterSync.server");
    const stripe = await liveStripeRegistrations();
    if (register.error || !register.data?.length || !stripe.ok) return { ok: false as const, message: "Stripe's registrations could not be read. Nothing was changed.", saved: [] as string[] };
    const review = reviewStripeRegistrations((register.data as any[]).map((r) => ({ code: String(r.code), status: String(r.status), registeredOn: r.registered_on ?? null, stripeRegistrationId: r.stripe_registration_id ?? null })), stripe.regs);
    const saved: string[] = [];
    for (const t of review.toRecord) {
      if (!t.registeredOn) continue;
      const { error } = await db.rpc("owner_tax_register_set", { _code: t.code, _patch: { status: "registered", registered_on: t.registeredOn, stripe_registration_id: t.stripeRegistrationId, reason: "Recorded from the active tax registration in the real Stripe account." } });
      if (!error) saved.push(t.code);
    }
    return saved.length === review.toRecord.length ? { ok: true as const, saved } : { ok: false as const, message: "Some states could not be recorded.", saved };
  });

/** Owner only: records a payment the Owner made to a state. It only adds to that state's "remitted" figure (kept in the permanent history); it moves no money and never exceeds the tax still held for the state. */
export const recordOwnerTaxPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ code: z.string().regex(/^[A-Za-z]{2}$/), amountCents: z.number().int().min(1).max(100_000_000_00) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const { data: isOwner, error: roleError } = await db.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (roleError || isOwner !== true) return { ok: false as const, message: "Only the Owner can record a tax payment." };
    const code = data.code.toUpperCase();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readTaxSales, TAX_ALL_FROM, TAX_ALL_TO } = await import("@/lib/tax/taxCenterRead.server");
    const read = await readTaxSales(supabaseAdmin as any, TAX_ALL_FROM, TAX_ALL_TO);
    if (read.unread.length > 0 || read.truncated) return { ok: false as const, message: "The tax figures could not be read in full, so nothing was recorded." };
    const held = buildTaxCenter(read.sales).states.find((s) => s.state === code)?.heldCents ?? 0;
    const row = await db.from("tax_state_register").select("remitted_cents").eq("code", code).maybeSingle();
    if (row.error || !row.data) return { ok: false as const, message: "That state could not be read. Nothing was recorded." };
    const remitted = Number(row.data.remitted_cents ?? 0);
    const problem = taxPaymentProblem(data.amountCents, held - remitted);
    if (problem) return { ok: false as const, message: problem };
    const { error } = await db.rpc("owner_tax_register_set", { _code: code, _patch: { remitted_cents: remitted + data.amountCents } });
    if (error) return { ok: false as const, message: String(error.message ?? "").includes("Only the Owner") ? "Only the Owner can record a tax payment." : "The payment could not be recorded. Nothing was changed." };
    return { ok: true as const, remittedCents: remitted + data.amountCents };
  });
