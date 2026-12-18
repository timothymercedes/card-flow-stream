/**
 * Instant paid-sale alerts for sellers, on every page. A confirmed payment writes one notice; this shows it at once
 * as a popup with View Order, plays the optional sale sound and keeps the count of paid orders still to send, which
 * the Seller Hub button shows. It decides nothing: the notice exists only after the server confirmed the payment.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import { isPaidSaleNotice, paidSaleOrderId, saleAlertsOn, saleSoundAllowed } from "@/lib/paidSaleNotice";
import { playSaleSound } from "@/lib/messageSound";
import type { SoundPrefs } from "@/lib/messageRules";
import { tx } from "@/lib/phase2Text";

type Notice = { id: string; type: string | null; body: string | null; link: string | null; created_at?: string | null };
const db = supabase as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Paid orders this seller still has to send. Updates live with the seller's orders. */
export function useSellerOpenOrders(userId: string | undefined, enabled: boolean): number {
  const [count, setCount] = useState(0);
  const load = useCallback(() => {
    if (!userId || !enabled) { setCount(0); return; }
    void supabase.from("orders").select("id", { count: "exact", head: true }).eq("seller_id", userId).eq("payment_status", "paid").in("status", ["pending", "paid", "processing"])
      .then(({ count: n }) => setCount(n ?? 0), () => undefined);
  }, [userId, enabled]);
  useEffect(() => { load(); }, [load]);
  useRealtimeChannel({ name: `seller-open-orders-${userId ?? "none"}`, enabled: !!userId && enabled }, (ch) => ch
    .on("postgres_changes" as never, { event: "*", schema: "public", table: "orders", filter: `seller_id=eq.${userId ?? ""}` } as never, () => load()));
  return count;
}

export function SaleAlerts({ userId }: { userId: string | undefined }) {
  const navigate = useNavigate();
  const shown = useRef<Set<string>>(new Set());
  const prefs = useRef<SoundPrefs>({});
  useEffect(() => {
    shown.current = new Set(); prefs.current = {};
    if (!userId) return;
    const read = () => void (db.from("notification_preferences").select("event_prefs, quiet_start, quiet_end, timezone").eq("user_id", userId).maybeSingle() as PromiseLike<{ data: SoundPrefs | null }>)
      .then(({ data }) => { prefs.current = data ?? {}; }, () => undefined);
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [userId]);

  useRealtimeChannel({ name: `sale-alerts-${userId ?? "none"}`, enabled: !!userId }, (ch) => ch
    .on("postgres_changes" as never, { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId ?? ""}` } as never, (payload: { new?: Notice }) => {
      const n = payload.new;
      if (!n || !isPaidSaleNotice(n) || shown.current.has(n.id)) return;
      shown.current.add(n.id);
      if (!saleAlertsOn(prefs.current.event_prefs)) return;
      const orderId = paidSaleOrderId(n.link);
      toast.success(tx("New paid order"), {
        id: `sale-${n.id}`, duration: 20000, description: String(n.body ?? "").replace(/^💰\s*/, ""),
        ...(orderId ? { action: { label: tx("View Order"), onClick: () => void navigate({ to: "/store", search: { section: "orders", order: orderId } }) } } : {}),
      });
      if (document.visibilityState === "visible" && saleSoundAllowed(prefs.current)) playSaleSound();
    }));
  return null;
}
