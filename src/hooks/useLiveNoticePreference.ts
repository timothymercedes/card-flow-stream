import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { liveNoticeOptIn, withLiveNoticeOptIn } from "@/lib/liveNoticePreference";

export function useLiveNoticePreference(userId?: string) {
  const client = useQueryClient();
  const queryKey = ["live-notice-preference", userId];
  const query = useQuery({
    queryKey, enabled: !!userId, staleTime: 0, retry: false, refetchOnWindowFocus: true,
    queryFn: async () => {
      if (!userId) return false;
      const { data, error } = await supabase.from("notification_preferences").select("event_prefs").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return liveNoticeOptIn(data?.event_prefs);
    },
  });
  const mutation = useMutation({
    mutationFn: async (on: boolean) => {
      if (!userId) throw new Error("Sign in to choose Live notices.");
      // Compare-and-swap avoids replacing a concurrently saved alert choice. Never optimistic consent.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await supabase.from("notification_preferences").select("event_prefs").eq("user_id", userId).maybeSingle();
        if (error) throw error;
        const event_prefs = withLiveNoticeOptIn(data?.event_prefs ?? {}, on);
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
    onSuccess: (on) => {
      client.setQueryData(queryKey, on);
      void client.invalidateQueries({ queryKey });
    },
  });
  return { on: query.isSuccess && query.data === true, ready: query.isSuccess, failed: query.isError,
    saving: mutation.isPending, save: mutation.mutateAsync, retry: query.refetch };
}