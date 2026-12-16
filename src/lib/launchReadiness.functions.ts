import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { ReadinessView } from "./launchReadiness";
import { assertStaffCodeUnlocked } from "./staffCode.server";

/** Owner only: decided on the server from the verified session and the roles table; anyone else gets nothing. */
export const getLaunchReadinessFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReadinessView | null> => {
    const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "owner" });
    if (error || data !== true) return null;
    await assertStaffCodeUnlocked(context.supabase);
    const { launchReadinessView } = await import("./launchReadiness.server");
    return launchReadinessView();
  });

async function ownerOnly(userId: string, caller: { rpc: Function }) {
  const owner = await caller.rpc("has_role", { _user_id: userId, _role: "owner" });
  if (owner.error || owner.data !== true) throw new Error("Owner only");
  await assertStaffCodeUnlocked(caller);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  if (!data?.length) throw new Error("Owner only");
  return db;
}

/** Owner only: whether members can still read buyer addresses straight from orders (the protection is off) or not (on). */
export const getAddressProtectionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await ownerOnly(context.userId, context.supabase);
    const { data, error } = await db.rpc("order_address_lock_state");
    return { available: !error, on: data === true };
  });

/**
 * Owner only: switch the buyer-address protection on (after the updated screens are published) or back off.
 * Recorded in the staff action history. Nothing is deleted either way.
 */
export const setAddressProtectionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ on: z.boolean(), confirm: z.literal("I have published the updated screens").optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await ownerOnly(context.userId, context.supabase);
    if (data.on && data.confirm !== "I have published the updated screens") return { ok: false as const, message: "Confirm that the updated screens are published first." };
    const { error } = await db.rpc(data.on ? "order_address_lock_apply" : "order_address_lock_release");
    if (error) return { ok: false as const, message: "The step could not run." };
    await db.from("admin_action_log").insert({ admin_id: context.userId, action: data.on ? "orders.address_protection_on" : "orders.address_protection_off", target_table: "orders", reason: data.on ? "Updated screens published" : "Switched back by the Owner" });
    const { data: now } = await db.rpc("order_address_lock_state");
    return { ok: true as const, on: now === true };
  });
