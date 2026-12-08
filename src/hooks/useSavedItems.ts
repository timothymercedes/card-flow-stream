import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { listSavedItems, saveItem, unsaveItem, type SavedItemRow, type SavedItemSource, type SavedItemsRead } from "@/lib/accountSync";

export type SaveOutcome = "saved" | "removed" | "full" | "unavailable" | "error";
const key = (userId: string | undefined) => ["member-saved-items", userId ?? "guest"] as const;

/**
 * The signed-in member's private bookmarks, read once and shared by every Save button on the page.
 * "unavailable" means account saving is not switched on: buttons stay hidden and nothing claims to be saved.
 */
export function useSavedItems() {
  const { user } = useAuth();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key(user?.id), enabled: !!user, staleTime: 30_000, retry: false,
    queryFn: (): Promise<SavedItemsRead> => listSavedItems(supabase, user!.id),
  });
  const read = query.data;
  const items: SavedItemRow[] = read?.status === "ok" ? read.items : [];
  const status: "checking" | "on" | "off" | "error" = !user || query.isPending ? "checking" : read?.status === "ok" ? "on" : read?.status === "unavailable" ? "off" : "error";

  const toggle = useCallback(async (source: SavedItemSource, itemId: string): Promise<SaveOutcome> => {
    if (!user) return "error";
    const saved = items.some((r) => r.source === source && r.item_id === itemId);
    const result = saved ? await unsaveItem(supabase, user.id, source, itemId) : await saveItem(supabase, user.id, source, itemId);
    if (result !== "ok") return result;
    // The list is read again so the button shows what the account really holds.
    await client.invalidateQueries({ queryKey: key(user.id) });
    return saved ? "removed" : "saved";
  }, [user, items, client]);

  return { status, items, isSaved: (source: SavedItemSource, itemId: string) => items.some((r) => r.source === source && r.item_id === itemId), toggle, refetch: query.refetch };
}
