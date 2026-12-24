import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

/** The database, not private profile reads in a browser, decides invite eligibility. */
export function useCollabInvite(streamId: string, hostId: string, hostUsername: string) {
  const notify = useServerFn(notifyActivityFn);
  return useMutation({
    mutationFn: async (target: { id: string; username: string }) => {
      if (target.id === hostId) throw new Error("That's you");
      const { error } = await supabase.from("stream_collab_invites").insert({
        stream_id: streamId, host_id: hostId, host_username: hostUsername,
        invitee_id: target.id, invitee_username: target.username,
      });
      if (error) {
        if (/duplicate|unique/i.test(error.message)) throw new Error(`@${target.username} already has an invite. Use the Collab panel to manage it.`);
        if (/verified/i.test(error.message)) throw new Error("Only age-verified (18+) members can collab.");
        throw new Error("The invite could not be sent. Check that you are the host and the show is still available.");
      }
      void notify({ data: { event: "collab_invite", streamId, inviteeId: target.id, variant: "collab" } }).catch(() => {});
      return target;
    },
    onSuccess: (target) => toast.success(`Invite sent to @${target.username}`),
    onError: (error) => toast.error(error.message),
  });
}