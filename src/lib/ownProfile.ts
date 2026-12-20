import { supabase } from "@/integrations/supabase/client";
import { forgetSharedReads, sharedRead } from "@/lib/sharedRead";

// When a page opens, several parts of the app (sign-in state, language, accessibility settings) each asked for the
// member's own profile row. They now share one request; the answer is kept only for the few seconds of start-up.
const key = (userId: string) => `own-profile:${userId}`;
export function readOwnProfile(userId: string, fresh = false) {
  if (fresh) forgetSharedReads(key(userId));
  return sharedRead(key(userId), 5_000, () => supabase.from("profiles").select("*").eq("id", userId).maybeSingle());
}
