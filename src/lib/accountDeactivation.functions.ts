import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { deactivateAccount, passwordChecker, reactivateAccount, readDeactivation, type DeactivationDeps } from "./accountDeactivation.server";

async function deps(): Promise<DeactivationDeps> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { admin: supabaseAdmin, checkPassword: await passwordChecker() };
}
const password = z.string().min(1).max(200).optional();

/** The signed-in member's own deactivation state, what must be finished first and how they confirm it is them. */
export const getDeactivationStatusFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => readDeactivation(await deps(), context.userId));
export const deactivateAccountFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ password, reason: z.string().max(500).optional() }).parse(d))
  .handler(async ({ data, context }) => deactivateAccount(await deps(), context.userId, data.password, data.reason));
export const reactivateAccountFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ password }).parse(d))
  .handler(async ({ data, context }) => reactivateAccount(await deps(), context.userId, data.password));
