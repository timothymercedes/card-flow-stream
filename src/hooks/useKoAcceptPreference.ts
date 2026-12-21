import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { koAcceptSaved, withKoAccept } from "@/lib/koRules";

/** The host's "Accept KickOut Requests" choice, kept on their account so it carries over to every show. */
export function useKoAcceptPreference(userId?: string, enabled = true) {
  const client = useQueryClient();
  const queryKey = ["ko-accept-preference", userId];
  const query = useQuery({
    queryKey, enabled: !!userId && enabled, staleTime: 0, retry: false,
    queryFn: async (): Promise<boolean | null> => {
      if (!userId) return null;
      const { data, error } = await supabase.from("notification_preferences").select("event_prefs").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return koAcceptSaved(data?.event_prefs);
    },
  });
  const mutation = useMutation({
    mutationFn: async (on: boolean) => {
      if (!userId) throw new Error("Sign in to change this.");
      // Compare-and-swap, so a setting saved at the same moment elsewhere is never replaced.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await supabase.from("notification_preferences").select("event_prefs").eq("user_id", userId).maybeSingle();
        if (error) throw error;
        const event_prefs = withKoAccept(data?.event_prefs ?? {}, on);
        if (!data) {
          const inserted = await supabase.from("notification_preferences").insert({ user_id: userId, event_prefs });
          if (!inserted.error) return on;
          if (inserted.error.code === "23505") continue;
          throw inserted.error;
        }
        const updated = await supabase.from("notification_preferences").update({ event_prefs })
          .eq("user_id", userId).filter("event_prefs", "eq", JSON.stringify(data.event_prefs)).select("user_id");
        if (updated.error) throw updated.error;
        if (updated.data.length > 0) return on;
      }
      throw new Error("Your settings changed elsewhere. Please try again.");
    },
    onSuccess: (on) => { client.setQueryData(queryKey, on); },
  });
  return { saved: query.isSuccess ? query.data : null, ready: query.isSuccess, failed: query.isError, saving: mutation.isPending, save: mutation.mutateAsync };
}
