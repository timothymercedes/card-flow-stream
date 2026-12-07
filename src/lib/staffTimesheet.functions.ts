import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { timeRpc, withUsernames } from "./staffTimesheet.server";
import type { Correction, Shift, TimeStatus } from "./staffTimesheet";

const range = z.object({ from: z.string().datetime(), to: z.string().datetime() }).strict();

export const getTimesheetStatus = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TimeStatus> => {
    const res = await timeRpc<Record<string, unknown>>(context.supabase, "staff_time_status");
    if (!res.installed) return { installed: false };
    if (res.error || !res.data) throw new Error(res.error ?? "Your timesheet could not be loaded.");
    return { installed: true, ...res.data } as TimeStatus;
  });

const ACTIONS = { acknowledge: "staff_time_acknowledge", clock_in: "staff_clock_in", clock_out: "staff_clock_out", break_start: "staff_break_start", break_end: "staff_break_end" } as const;
export const timesheetAction = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ action: z.enum(["acknowledge", "clock_in", "clock_out", "break_start", "break_end"]), version: z.number().int().optional() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<unknown>(context.supabase, ACTIONS[data.action], data.action === "acknowledge" ? { _version: data.version ?? 0 } : undefined);
    return { ok: res.installed && !res.error, error: res.installed ? res.error : "Timesheets are not switched on yet." };
  });

/** Sent about once a minute while the staff area is open; says only whether anything was clicked, tapped or typed. */
export const reportStaffActivity = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ interacted: z.boolean() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<boolean>(context.supabase, "staff_activity_ping", { _interacted: data.interacted });
    return { installed: res.installed, recorded: res.data === true };
  });

export const getMyTimesheet = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => range.parse(input))
  .handler(async ({ data, context }) => {
    const [shifts, corrections] = await Promise.all([
      timeRpc<Shift[]>(context.supabase, "staff_time_my_shifts", { _from: data.from, _to: data.to }),
      timeRpc<Correction[]>(context.supabase, "staff_time_my_corrections"),
    ]);
    return { installed: shifts.installed, error: shifts.error ?? corrections.error, shifts: shifts.data ?? [], corrections: corrections.data ?? [] };
  });

export const requestTimeCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ shiftId: z.string().uuid().nullable(), start: z.string().datetime(), end: z.string().datetime(), reason: z.string().trim().min(10).max(500) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<string>(context.supabase, "staff_time_request_correction", { _shift: data.shiftId, _clock_in: data.start, _clock_out: data.end, _reason: data.reason });
    return { ok: res.installed && !res.error, error: res.error };
  });

/** Owner only (checked in the database): every staff member's shifts and the corrections waiting for a decision. */
export const getOwnerTimesheets = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => range.parse(input))
  .handler(async ({ data, context }) => {
    const [shifts, pending] = await Promise.all([
      timeRpc<Shift[]>(context.supabase, "owner_time_shifts", { _from: data.from, _to: data.to }),
      timeRpc<Correction[]>(context.supabase, "owner_time_corrections", { _status: "pending" }),
    ]);
    return { installed: shifts.installed, error: shifts.error ?? pending.error,
      shifts: await withUsernames(context.supabase, shifts.data ?? []), pending: await withUsernames(context.supabase, pending.data ?? []) };
  });

export const decideTimeCorrection = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid(), approve: z.boolean(), note: z.string().trim().max(500) }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<unknown>(context.supabase, "owner_time_decide", { _correction: data.id, _approve: data.approve, _note: data.note });
    return { ok: res.installed && !res.error, error: res.error };
  });

export type ShiftDetail = { shift: Shift; minutes: { minute: string; interacted: boolean }[]; work: { at: string; action: string; record: string | null }[] };
export const getOwnerShiftDetail = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).strict().parse(input))
  .handler(async ({ data, context }) => {
    const res = await timeRpc<ShiftDetail>(context.supabase, "owner_time_shift_detail", { _shift: data.id });
    return { error: res.error, detail: res.data };
  });
