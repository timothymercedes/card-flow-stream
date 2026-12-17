import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { TAX_REGISTER_STATUSES } from "@/lib/tax/taxRegister";
import { collapseTaxDecisions } from "@/lib/tax/taxDecisionList";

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
    return {
      ok: true as const,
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
