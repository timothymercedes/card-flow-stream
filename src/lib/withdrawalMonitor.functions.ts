import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { MonitorView } from "./withdrawalMonitor";

type Result = { ok: boolean; message: string };
const REFUSED: Result = { ok: false, message: "Owner only." };

/** Owner only, decided on the server from the verified session and the roles table; anyone else gets nothing. */
export const getWithdrawalMonitorFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MonitorView | null> => {
    const m = await import("./withdrawalMonitor.server");
    return (await m.isOwner(context.userId)) ? m.withdrawalMonitorView() : null;
  });

export const checkWithdrawalWithProviderFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<Result> => {
    const m = await import("./withdrawalMonitor.server");
    if (!(await m.isOwner(context.userId))) return REFUSED;
    try { return await m.checkWithProvider(data.id); } catch { return { ok: false, message: "The provider could not be read. Nothing was changed." }; }
  });

export const recordWithdrawalNotSentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), reason: z.string().trim().min(10).max(300) }).parse(d))
  .handler(async ({ data, context }): Promise<Result> => {
    const m = await import("./withdrawalMonitor.server");
    if (!(await m.isOwner(context.userId))) return REFUSED;
    return m.recordNotSent(data.id, context.userId, data.reason);
  });

export const reviewWithdrawalAlertFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ source: z.enum(["sending", "control", "integrity"]), ref: z.string().min(1).max(60), note: z.string().trim().min(3).max(300) }).parse(d))
  .handler(async ({ data, context }): Promise<Result> => {
    const m = await import("./withdrawalMonitor.server");
    if (!(await m.isOwner(context.userId))) return REFUSED;
    return m.reviewAlert(context.userId, data.source, data.ref, data.note);
  });
