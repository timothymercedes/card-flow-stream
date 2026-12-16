import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type TesterAccount = { user_id: string; username: string | null; added_at: string; note: string | null; added_by: string | null };

/** Owner and Admins: accounts in the private testing program. The database function checks the role itself. */
export const listTesters = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("tester_accounts_list");
    if (error || !data) return { ok: false as const };
    return { ok: true as const, testers: data as unknown as TesterAccount[] };
  });

export const setTester = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ account: z.string().trim().min(1).max(80), on: z.boolean(), note: z.string().trim().max(200).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc("tester_account_set", { _account: data.account, _on: data.on, ...(data.note ? { _note: data.note } : {}) });
    if (error || !res) return { ok: false as const, reason: "refused" as const };
    const r = res as unknown as { ok: boolean; changed?: boolean };
    return r.ok ? { ok: true as const, changed: r.changed === true } : { ok: false as const, reason: "not_found" as const };
  });

/** Whether the signed-in member is in the testing program. */
export const myTesterStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row = await supabaseAdmin.from("tester_accounts").select("user_id").eq("user_id", context.userId).maybeSingle();
    return { tester: !row.error && !!row.data };
  });

/** A member joins the private testing program with an invitation code. Regular use of the site never needs one. */
export const joinTestingProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().min(1).max(64) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const existing = await supabaseAdmin.from("tester_accounts").select("user_id").eq("user_id", context.userId).maybeSingle();
    if (existing.error) return { ok: false as const, reason: "unavailable" as const };
    if (existing.data) return { ok: true as const, already: true };
    const invite = await supabaseAdmin.rpc("redeem_beta_invite", { _code: data.code.toUpperCase() });
    if (invite.error || !invite.data) return { ok: false as const, reason: "invalid" as const };
    const added = await supabaseAdmin.from("tester_accounts").insert({ user_id: context.userId, note: "Joined with an invitation code" });
    if (added.error) return { ok: false as const, reason: "unavailable" as const };
    return { ok: true as const, already: false };
  });
