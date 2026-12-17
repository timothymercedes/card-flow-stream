import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUYER_FEE_LABELS, readBuyerFeeLabel } from "@/lib/buyerFeeLabel";

/** Anyone: which name to show for the buyer's card processing line. Nothing else about the setting is exposed. */
export const getBuyerFeeLabel = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any).rpc("buyer_fee_label");
    return { label: readBuyerFeeLabel(error ? null : data) };
  } catch { return { label: readBuyerFeeLabel(null) }; }
});

/** Owner only (the database shows nothing to anyone else): the setting, its compliance record and the permanent history. */
export const getOwnerBuyerFeeLabel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase as any;
    const [setting, history] = await Promise.all([
      db.from("buyer_fee_label_settings").select("label,compliance_confirmed_at,compliance_note,updated_at").maybeSingle(),
      db.from("buyer_fee_label_history").select("id,changed_at,before,after").order("id", { ascending: false }).limit(50),
    ]);
    if (setting.error || !setting.data) return { ok: false as const };
    return {
      ok: true as const,
      label: readBuyerFeeLabel(setting.data.label),
      complianceConfirmedAt: (setting.data.compliance_confirmed_at ?? null) as string | null,
      complianceNote: (setting.data.compliance_note ?? null) as string | null,
      updatedAt: String(setting.data.updated_at),
      history: ((history.data ?? []) as any[]).map((h) => ({ id: Number(h.id), at: String(h.changed_at), from: readBuyerFeeLabel(h.before?.label), to: readBuyerFeeLabel(h.after?.label), note: (h.after?.compliance_note ?? null) as string | null })),
    };
  });

/** Owner only: change the name. The database checks the Owner and refuses the preferred name without a written compliance record. */
export const setOwnerBuyerFeeLabel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ label: z.enum(BUYER_FEE_LABELS), complianceNote: z.string().trim().max(1000).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await (context.supabase as any).rpc("owner_set_buyer_fee_label", { _label: data.label, _compliance_note: data.complianceNote });
    if (!error) return { ok: true as const };
    const m = String(error.message ?? "");
    return { ok: false as const, error: m.includes("Only the Owner") ? "Only the Owner can change the fee name." : m.includes("Record who confirmed") ? "Record who confirmed compliance (Stripe and legal counsel) before using this name." : "The name could not be changed. Nothing was saved." };
  });
