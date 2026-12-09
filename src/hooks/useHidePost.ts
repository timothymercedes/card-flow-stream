import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { normalizeHistory } from "@/lib/activityHistory";
import { writeSynced } from "@/lib/accountSync";
import { hidePost, isHiddenPost, unhidePost } from "@/lib/discoveryPreferences";
import { tx } from "@/lib/phase2Text";

/**
 * "Hide this post": one private list on the member's account, shared by the Community Feed and Reels,
 * so a post hidden in one place is hidden in the other (and its reposts with it). It changes only the
 * member's own view; nobody is told and nothing about the post changes.
 */
export function useHidePost() {
  const { user } = useAuth();
  const { preferences, history, save } = useDiscoveryPreferences();
  function setHidden(postId: string, hide: boolean) {
    const next = normalizeHistory({ ...history, discovery: hide ? hidePost(preferences, postId) : unhidePost(preferences, postId) });
    save(next);
    // Sent to the account at once as well, so leaving the page straight after hiding never loses the choice.
    if (user) void writeSynced(supabase, user.id, "activity", next).catch(() => {});
    if (hide) toast.message(tx("Post hidden from your feed"), { action: { label: tx("Undo"), onClick: () => setHidden(postId, false) } });
  }
  return { preferences, isHidden: (postId: string) => isHiddenPost(preferences, postId), setHidden };
}
