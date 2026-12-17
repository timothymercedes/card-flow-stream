// Seller identity for Marketplace cards and badges: one batched public read (public_seller_cards) for every
// card on screen, so signed-out visitors and members see the same current picture, names and badges.
import { supabase } from "@/integrations/supabase/client";

export type SellerIdentity = {
  id: string; username: string | null; avatar_url: string | null; store_logo_url: string | null; shop_name: string | null; verified: boolean; trusted: boolean;
};

const FRESH_MS = 60_000;
const cache = new Map<string, { at: number; value: SellerIdentity | null }>();
let waiting = new Map<string, Array<(v: SellerIdentity | null) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  const batch = waiting; waiting = new Map(); timer = null;
  const ids = [...batch.keys()];
  const found = new Map<string, SellerIdentity>();
  let failed = false;
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.rpc("public_seller_cards", { _ids: ids.slice(i, i + 200) });
    if (error) { failed = true; continue; }
    for (const row of data ?? []) found.set(row.id, { ...row, verified: !!row.verified, trusted: !!row.trusted });
  }
  for (const [id, resolvers] of batch) {
    const value = found.get(id) ?? null;
    // A failed read is not remembered, so the next card asks again instead of staying blank.
    if (!failed || value) cache.set(id, { at: Date.now(), value });
    for (const resolve of resolvers) resolve(value);
  }
}

/** The seller's current public identity; null for an account that is not a seller. Requests made together share one read. */
export function loadSellerIdentity(sellerId: string): Promise<SellerIdentity | null> {
  const hit = cache.get(sellerId);
  if (hit && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.value);
  return new Promise((resolve) => {
    const list = waiting.get(sellerId);
    if (list) list.push(resolve); else waiting.set(sellerId, [resolve]);
    timer ??= setTimeout(() => void flush(), 15);
  });
}

export function peekSellerIdentity(sellerId: string): SellerIdentity | null {
  return cache.get(sellerId)?.value ?? null;
}

/** Called when a profile or store picture, name or badge changed, so every card reads the new one. */
export function forgetSellerIdentities(): void { cache.clear(); }

/** The picture a card shows: the member's profile picture, or the store logo when there is none. */
export const sellerPicture = (s: Pick<SellerIdentity, "avatar_url" | "store_logo_url">): string | null => s.avatar_url || s.store_logo_url || null;

/** PullBid-owned retail (PB Store) and supplier products are never shown as an individual member's listing. */
export const isMemberSellerListing = (l: { channel?: string | null }): boolean => !l.channel || l.channel === "marketplace";
