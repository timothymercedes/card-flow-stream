import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeChannel } from "@/lib/realtime";
import type { MemberCounts } from "@/lib/memberAttention";

type Reply = { count: number | null; error: unknown };
// Tables added after the generated types are read through the same signed-in client; their own read rules still apply.
const db = supabase as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** A head count of the caller's own rows; a refused or failed read is unknown, never zero. */
const read = async (query: PromiseLike<Reply>): Promise<number | null> => {
  try { const r = await query; return r.error ? null : r.count ?? 0; } catch { return null; }
};

/** Won auctions still to pay, only while their show is open (the same rule as Payment Required in My Orders). */
async function unpaidOpenWins(userId: string): Promise<number | null> {
  try {
    const wins = await supabase.from("orders").select("id,stream_id").eq("buyer_id", userId).eq("payment_status", "awaiting_payment").not("stream_id", "is", null).not("status", "in", "(cancelled,canceled,refunded)").limit(200);
    if (wins.error) return null;
    const ids = [...new Set((wins.data ?? []).map((o) => o.stream_id).filter((id): id is string => !!id))];
    if (!ids.length) return 0;
    const shows = await supabase.from("live_streams").select("id,ended_at").in("id", ids);
    if (shows.error) return null;
    const open = new Set((shows.data ?? []).filter((s) => !s.ended_at).map((s) => s.id));
    return (wins.data ?? []).filter((o) => o.stream_id && open.has(o.stream_id)).length;
  } catch { return null; }
}

const memberKey = (userId: string | undefined) => ["member-attention", userId] as const;

/**
 * Every member's own counts for the badges on menus, tabs and cards and for the Needs Your Attention panels.
 * One shared read per account (all placements show the same figures), refreshed on return to the page, every
 * minute and by the live updates AppShell listens for. The database's own rules decide what each member can count.
 */
export function useMemberAttention(enabled = true) {
  const { user, profile } = useAuth();
  const client = useQueryClient();
  const userId = enabled ? user?.id : undefined;
  const seller = (profile as { seller_status?: string } | null)?.seller_status === "approved";
  const query = useQuery({
    queryKey: [...memberKey(userId), seller], enabled: !!userId, staleTime: 15_000, refetchInterval: 60_000, refetchIntervalInBackground: false, retry: false,
    queryFn: async (): Promise<MemberCounts> => {
      const me = userId!, now = new Date().toISOString();
      const head = { count: "exact" as const, head: true };
      const sum = (parts: (number | null)[]) => (parts.some((p) => p === null) ? null : parts.reduce<number>((s, p) => s + (p ?? 0), 0));
      const [cart, payment, marketCounters, liveCounters, vaultMine, vaultReceived, trades, buyerDisputes, notices, toShip, sellerOffers, sellerDisputes] = await Promise.all([
        // A won auction is never a cart item: it is paid in the show or under Payment Required in My Orders.
        read(supabase.from("orders").select("id", head).eq("buyer_id", me).eq("payment_status", "awaiting_payment").is("stream_id", null)),
        unpaidOpenWins(me),
        read(supabase.from("offers").select("id", head).eq("buyer_id", me).eq("status", "countered").gt("expires_at", now)),
        read(db.from("queue_offers").select("id", head).eq("buyer_id", me).eq("status", "countered").eq("turn", "buyer").gt("expires_at", now)),
        read(supabase.from("vault_offers").select("id", head).eq("buyer_id", me).eq("turn", "buyer").in("status", ["pending", "countered"]).gt("expires_at", now)),
        read(supabase.from("vault_offers").select("id", head).eq("owner_id", me).eq("turn", "owner").in("status", ["pending", "countered"]).gt("expires_at", now)),
        read(supabase.from("trades").select("id", head).eq("to_user", me).eq("status", "pending")),
        read(supabase.from("disputes").select("id", head).eq("buyer_id", me).is("closed_at", null)),
        read(supabase.from("notifications").select("id", head).eq("user_id", me).eq("read", false).is("dismissed_at", null).not("type", "in", "(message,dm)").or("link.is.null,link.not.like./messages*")),
        seller ? read(supabase.from("orders").select("id", head).eq("seller_id", me).eq("payment_status", "paid").in("status", ["pending", "paid", "processing"])) : undefined,
        seller ? read(supabase.from("offers").select("id", head).eq("seller_id", me).eq("status", "pending").gt("expires_at", now)) : undefined,
        seller ? read(supabase.from("disputes").select("id", head).eq("seller_id", me).is("closed_at", null)) : undefined,
      ]);
      return {
        cart, payment, buyerOffers: sum([marketCounters, liveCounters, vaultMine]), receivedOffers: vaultReceived, trades, buyerDisputes, notices,
        ...(toShip !== undefined ? { toShip } : {}), ...(sellerOffers !== undefined ? { sellerOffers } : {}), ...(sellerDisputes !== undefined ? { sellerDisputes } : {}),
      };
    },
  });
  const refresh = useCallback(() => { void client.invalidateQueries({ queryKey: memberKey(userId) }); }, [client, userId]);
  // While loading nothing is claimed; a read that failed outright leaves every count unknown rather than cleared.
  const counts: MemberCounts = query.data ?? (query.isError ? { cart: null, payment: null, buyerOffers: null, trades: null, notices: null } : {});
  return { counts, signedIn: !!userId, seller, ready: !!query.data, refresh };
}

/**
 * Live updates for the shared counts. Mounted once, by the page frame: the member's purchases, their sales and their
 * notices (offers, trades and disputes each write a notice), each on a connection of its own.
 */
export function useMemberAttentionLive(userId: string | undefined, seller: boolean) {
  const client = useQueryClient();
  const bump = () => { void client.invalidateQueries({ queryKey: memberKey(userId) }); };
  useRealtimeChannel({ name: `cart-${userId ?? "none"}`, enabled: !!userId }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "orders", filter: `buyer_id=eq.${userId ?? ""}` } as never, bump));
  useRealtimeChannel({ name: `seller-open-orders-${userId ?? "none"}`, enabled: !!userId && seller }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "orders", filter: `seller_id=eq.${userId ?? ""}` } as never, bump));
  useRealtimeChannel({ name: `member-attention-notices-${userId ?? "none"}`, enabled: !!userId }, (ch) => ch.on("postgres_changes" as never, { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId ?? ""}` } as never, bump));
}
