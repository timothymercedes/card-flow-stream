import { supabase } from "@/integrations/supabase/client";

export type SellerBasics = { username: string | null; avatar_url: string | null; shop_name: string | null };

/**
 * Seller name and picture for badges and rails. Members read their normal profile row;
 * visitors who are not signed in get the public projection (no shop name), because the
 * profiles table refuses them and a refused read would leave the seller blank.
 */
export async function fetchSellerBasics(sellerId: string): Promise<SellerBasics | null> {
  const { data: s } = await supabase.auth.getSession();
  if (s.session) {
    const { data } = await supabase.from("profiles").select("username, avatar_url, shop_name").eq("id", sellerId).maybeSingle();
    return data ? { username: data.username, avatar_url: data.avatar_url, shop_name: data.shop_name } : null;
  }
  const { data } = await supabase.rpc("public_profiles_by_ids", { _ids: [sellerId] });
  const row = data?.[0];
  return row ? { username: row.username, avatar_url: row.avatar_url, shop_name: null } : null;
}
