import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ShoppingProduct } from "./bazaarShopping";

/** Admin/owner-only preview of any PB Bazaar Direct product (draft, published, paused, private_test); checkout only for private_test for test-mode checkout. Never used by public pages. */
export const getBazaarPrivateTestProducts = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ ids: z.array(z.string().uuid()).max(100) }).parse(i))
  .handler(async ({ data, context }): Promise<ShoppingProduct[]> => {
    if (!data.ids.length) return [];
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("is_bazaar_admin", { _uid: context.userId });
    if (roleError || !isAdmin) return [];
    // Read as the caller: bazaar_products RLS limits unpublished rows to current store staff / Bazaar admins.
    const { data: rows, error } = await context.supabase.from("bazaar_products")
      .select("id,title,description,department,brand,model,condition,specifications,images,status,bazaar_stores!inner(id,slug,name,store_type,verification_status,logo_url,shipping_policy,return_policy,processing_days,status),bazaar_product_variants(id,sku,options,price_cents,compare_at_cents,quantity,is_active)")
      .in("id", [...new Set(data.ids)]).in("status", ["draft", "published", "paused", "private_test"]).eq("bazaar_stores.slug", "pb-bazaar-direct");
    if (error) throw new Error("Couldn't load private test products.");
    return (rows ?? []).map(({ status, bazaar_stores: { status: _ss, ...store }, bazaar_product_variants: vs, ...p }) => ({
      ...p, preview_status: status, images: p.images ?? [], bazaar_stores: store,
      bazaar_product_variants: vs.filter((v) => status !== "private_test" || v.is_active).map((v) => ({ ...v, available: v.quantity > 0, reason: v.quantity > 0 ? null : "sold_out" as const })),
    })) as ShoppingProduct[];
  });
