import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { pbStoreProductSchema, pbStoreListingRow, changedFields, PB_STORE_AUDIT_ACTION } from "./pbStore";

async function callerCanPost(db: any, userId: string) {
  const results = await Promise.all([
    db.rpc("has_role", { _user_id: userId, _role: "admin" }),
    db.rpc("has_role", { _user_id: userId, _role: "owner" }),
  ]);
  // The authoritative role helper also rejects suspended, banned and deleted accounts.
  return results.some(result => !result.error && result.data === true);
}

/** Whether the signed-in caller may add PB Store products (owner/admin only). */
export const canManagePbStore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => ({ allowed: await callerCanPost(context.supabase, context.userId) }));

/** Owner/admin adds a fixed-price PB Store product; the insert runs as the caller so listing rules still apply. */
export const createPbStoreProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => pbStoreProductSchema.parse(d))
  .handler(async ({ context, data }) => {
    if (!await callerCanPost(context.supabase, context.userId)) throw new Error("Only active admins and owners can add PB Store products.");
    const { data: row, error } = await context.supabase.from("listings").insert(pbStoreListingRow(data, context.userId) as never).select("id").single();
    if (error || !row) { console.error("pb store insert failed", error); throw new Error("The product couldn't be saved. Please try again."); }
    return { id: (row as { id: string }).id };
  });

async function staffClients(context: { supabase: any; userId: string }) {
  if (!await callerCanPost(context.supabase, context.userId)) throw new Error("Only active admins and owners can manage PB Store products.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: context.supabase, admin: supabaseAdmin, userId: context.userId };
}

/** Every PB Store product, including archived ones, for staff management. */
export const listManagedPbStoreProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { listManagedProducts } = await import("./pbStoreManage.server");
    return listManagedProducts(await staffClients(context));
  });

/** Edit name, description, price, stock, shipping and the 2–10 photos of a PB Store product. */
export const updatePbStoreProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), product: pbStoreProductSchema }).parse(d))
  .handler(async ({ context, data }) => {
    const { applyPbStoreChange } = await import("./pbStoreManage.server");
    return applyPbStoreChange(await staffClients(context), data.id, { kind: "edit", input: data.product });
  });

/** Archive hides a product from shoppers without deleting it; restore puts it back. */
export const setPbStoreProductArchived = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), archived: z.boolean() }).parse(d))
  .handler(async ({ context, data }) => {
    const { applyPbStoreChange } = await import("./pbStoreManage.server");
    return applyPbStoreChange(await staffClients(context), data.id, { kind: data.archived ? "archive" : "restore" });
  });

/** Retained change history of one PB Store product (staff only; shoppers never see it). */
export const getPbStoreProductHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ context, data }) => {
    const c = await staffClients(context);
    const { data: rows, error } = await c.db.from("admin_action_log")
      .select("id,action,created_at,admin_id,before_state,after_state")
      .eq("target_table", "listings").eq("target_id", data.id).in("action", Object.values(PB_STORE_AUDIT_ACTION))
      .order("created_at", { ascending: false }).limit(50);
    if (error) throw new Error("History couldn't be loaded. Please try again.");
    return ((rows ?? []) as { id: string; action: string; created_at: string; admin_id: string; before_state: Record<string, unknown> | null; after_state: Record<string, unknown> | null }[])
      .map((r) => ({ id: r.id, action: r.action, at: r.created_at, byYou: r.admin_id === context.userId, changed: changedFields(r.before_state, r.after_state) }));
  });
