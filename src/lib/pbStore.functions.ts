import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canEnterAdministration } from "./administration";
import { pbStoreProductSchema, pbStoreListingRow } from "./pbStore";

async function callerRoles(db: any, userId: string) {
  const { data, error } = await db.from("user_roles").select("role").eq("user_id", userId);
  if (error) return [] as string[];
  return (data ?? []).map((r: { role: string }) => r.role) as string[];
}

/** Whether the signed-in caller may add PB Store products (owner/admin only). */
export const canManagePbStore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => ({ allowed: canEnterAdministration(await callerRoles(context.supabase, context.userId)) }));

/** Owner/admin adds a fixed-price PB Store product; the insert runs as the caller so listing rules still apply. */
export const createPbStoreProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => pbStoreProductSchema.parse(d))
  .handler(async ({ context, data }) => {
    if (!canEnterAdministration(await callerRoles(context.supabase, context.userId))) throw new Error("Only PullBid Live staff can add PB Store products.");
    const { data: row, error } = await context.supabase.from("listings").insert(pbStoreListingRow(data, context.userId) as never).select("id").single();
    if (error || !row) { console.error("pb store insert failed", error); throw new Error("The product couldn't be saved. Please try again."); }
    return { id: (row as { id: string }).id };
  });
