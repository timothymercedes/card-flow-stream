import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { callStaffCode, ownerStaffCodeCall, readStaffCodeStatus } from "./staffCode.server";
import type { StaffCodeOverviewRow, StaffCodeResetRequest } from "./staffCode";

const code = z.string().min(1).max(200);

export const getStaffCodeStatus = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => readStaffCodeStatus(context.supabase));

export const verifyStaffCode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ code }).strict().parse(input))
  .handler(async ({ data, context }) => callStaffCode(context.supabase, "staff_code_verify", { _code: data.code }));

export const setStaffCode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ code, confirm: code, current: code.optional() }).strict().parse(input))
  .handler(async ({ data, context }) => callStaffCode(context.supabase, "staff_code_set", { _code: data.code, _confirm: data.confirm, _current: data.current ?? null }));

export const recoverStaffCode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ code, confirm: code }).strict().parse(input))
  .handler(async ({ data, context }) => callStaffCode(context.supabase, "staff_code_recover", { _code: data.code, _confirm: data.confirm }));

export const lockStaffCode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { await (context.supabase as unknown as { rpc(fn: string): PromiseLike<unknown> }).rpc("staff_code_lock"); return { ok: true }; });

/** Owner only (checked in the database): each staff account's code status. Never a code or its hash. */
export const getStaffCodeOverview = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const res = await ownerStaffCodeCall<StaffCodeOverviewRow[]>(context.supabase, "staff_code_overview");
    const rows = res.data ?? [];
    if (rows.length) {
      const names = await context.supabase.from("profiles").select("id,username").in("id", rows.map((r) => r.user_id));
      const by = new Map((names.data ?? []).map((p) => [p.id, p.username]));
      for (const r of rows) r.username = by.get(r.user_id) ?? null;
    }
    return { installed: res.installed, error: res.error, rows };
  });

export const ownerResetStaffCode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ userId: z.string().uuid(), reason: z.string().trim().min(5).max(300) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await ownerStaffCodeCall<{ ok: boolean }>(context.supabase, "staff_code_owner_reset", { _target: data.userId, _reason: data.reason });
    return { ok: !res.error && res.installed, installed: res.installed, error: res.error };
  });

/** A staff member who forgot their code asks for a reset. Nothing changes until the Owner approves it. */
export const requestStaffCodeReset = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => callStaffCode(context.supabase, "staff_code_request_reset"));

/** Owner only (checked in the database): reset requests, newest waiting first. Never a code or its hash. */
export const getStaffCodeResetRequests = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const res = await ownerStaffCodeCall<StaffCodeResetRequest[]>(context.supabase, "staff_code_reset_requests");
    const rows = res.data ?? [];
    if (rows.length) {
      const names = await context.supabase.from("profiles").select("id,username").in("id", [...new Set(rows.map((r) => r.user_id))]);
      const by = new Map((names.data ?? []).map((p) => [p.id, p.username]));
      for (const r of rows) r.username = by.get(r.user_id) ?? null;
    }
    return { installed: res.installed, error: res.error, rows };
  });

export const decideStaffCodeReset = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ requestId: z.number().int().positive(), approve: z.boolean(), reason: z.string().trim().min(5).max(300) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await ownerStaffCodeCall<{ ok: boolean; approved: boolean }>(context.supabase, "staff_code_owner_decide_reset", { _request: data.requestId, _approve: data.approve, _reason: data.reason });
    return { ok: !res.error && res.installed, approved: res.data?.approved === true, error: res.error };
  });
