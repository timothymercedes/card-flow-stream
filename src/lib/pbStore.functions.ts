import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pbStoreProductSchema, pbStoreListingRow } from "./pbStore";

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
