import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { liveSellerSalesOpen } from "./paymentConfirmation";

/** The largest single production test checkout the Owner has set (shown to Admins on the list page). */
async function totalCap(): Promise<number> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("production_test_settings").select("max_total_cents").maybeSingle();
    return Number(data?.max_total_cents ?? 0);
  } catch { return 0; }
}

export type LiveTestAccount = { user_id: string; username: string | null; added_at: string; added_by: string | null; staff_role: string | null };
export type LiveTestEvent = { id: number; action: "added" | "removed"; at: string; actor_role: string; username: string | null; actor: string | null };

/** Owner and Admins: the designated test accounts, their history and whether real test payments are possible. */
export const listLiveTestAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // The database function checks the caller's role itself and refuses everyone else.
    const { data, error } = await context.supabase.rpc("live_test_accounts_list");
    if (error || !data) return { ok: false as const };
    const d = data as unknown as { accounts: LiveTestAccount[]; history: LiveTestEvent[] };
    return {
      ok: true as const, accounts: d.accounts ?? [], history: d.history ?? [],
      approved: await (await import("./productionTesting.server")).productionTestingEnabled(),
      publicSalesOpen: liveSellerSalesOpen(process.env["LIVE_SELLER_SALES_RELEASED"]),
      capCents: await totalCap(),
    };
  });

export const setLiveTestAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ account: z.string().trim().min(1).max(80), on: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc("live_test_account_set", { _account: data.account, _on: data.on });
    if (error || !res) return { ok: false as const, reason: "refused" as const };
    const r = res as unknown as { ok: boolean; changed?: boolean; reason?: string };
    return r.ok ? { ok: true as const, changed: r.changed === true } : { ok: false as const, reason: r.reason === "limit" ? "limit" as const : r.reason === "not_staff" ? "not_staff" as const : "not_found" as const };
  });
