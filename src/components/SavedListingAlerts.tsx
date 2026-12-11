import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { tx } from "@/lib/phase2Text";

const key = (userId: string | undefined) => ["saved-listing-alerts", userId] as const;
/** The member's own choice per saved Marketplace item. Null while the alerts feature is not installed, so the
 *  switch is simply not shown instead of pretending to work. */
export function useListingAlerts(userId: string | undefined) {
  return useQuery({
    queryKey: key(userId), enabled: !!userId, retry: false, staleTime: 30_000,
    queryFn: async (): Promise<Record<string, boolean> | null> => {
      const { data, error } = await (supabase as any).from("listing_favorites").select("listing_id,alerts_enabled").eq("user_id", userId).limit(1000);
      if (error) return null;
      return Object.fromEntries(((data ?? []) as { listing_id: string; alerts_enabled: boolean }[]).map((row) => [row.listing_id, row.alerts_enabled !== false]));
    },
  });
}

/** Price-drop, back-in-stock, open-for-trades and auction-ending alerts for one saved item. The database changes only the member's own row. */
export function SavedListingAlertSwitch({ userId, listingId, on }: { userId: string; listingId: string; on: boolean }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (busy) return;
    setBusy(true);
    const { data, error } = await (supabase as any).rpc("set_listing_alerts", { _listing: listingId, _on: !on });
    setBusy(false);
    if (error || data !== true) { toast.error(tx("Alerts for this item could not be changed.")); return; }
    queryClient.setQueryData(key(userId), (current: Record<string, boolean> | null | undefined) => (current ? { ...current, [listingId]: !on } : current));
  }
  const Icon = on ? Bell : BellOff;
  return <Button type="button" variant="outline" size="sm" className="mt-2 w-full" disabled={busy} aria-pressed={on} onClick={() => void toggle()}><Icon className="h-4 w-4" aria-hidden="true" />{on ? tx("Price and stock alerts on") : tx("Price and stock alerts off")}</Button>;
}
