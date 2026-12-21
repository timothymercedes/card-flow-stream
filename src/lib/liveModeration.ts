// The one way a host or moderator records an action on a member of a live show, used by the dashboard, the chat
// member menu and the message menu. It reports success only when the record was really saved (the old code said
// "banned" while the database had refused the row), and tells every device in the room to re-read the records.
import { supabase } from "@/integrations/supabase/client";
import { ringLiveDoorbell } from "@/lib/liveDoorbell";
import { liveActionRow, type LiveAction } from "@/lib/liveRemoval";

export type LiveActionResult = { ok: true } | { ok: false; problem: string };
const staffRefusal = (message: string | undefined) => /staff|admin/i.test(message ?? "");

export async function recordLiveAction(streamId: string, actorId: string | null | undefined, target: { id: string; username: string }, action: LiveAction, durationSec = 0): Promise<LiveActionResult> {
  if (!actorId) return { ok: false, problem: "Sign in again to moderate this show." };
  if (action === "ban") {
    // The removal record first: it is the one that refuses staff accounts, so nothing half-applies.
    const ban = await supabase.from("stream_user_bans").upsert({ stream_id: streamId, banned_user_id: target.id, banned_by: actorId } as never, { onConflict: "stream_id,banned_user_id", ignoreDuplicates: true });
    if (ban.error) return { ok: false, problem: staffRefusal(ban.error.message) ? "Staff members cannot be removed." : "The removal did not save. Please try again." };
  }
  const { error } = await supabase.from("stream_chat_actions").insert(liveActionRow(streamId, actorId, target, action, durationSec) as never);
  if (error) {
    if (action === "ban") await supabase.from("stream_user_bans").delete().eq("stream_id", streamId).eq("banned_user_id", target.id);
    return { ok: false, problem: "That did not save. Please try again." };
  }
  if (action === "unban") {
    const lifted = await supabase.from("stream_user_bans").delete().eq("stream_id", streamId).eq("banned_user_id", target.id);
    if (lifted.error) return { ok: false, problem: "The member could not be let back in. Please try again." };
  }
  ringLiveDoorbell(streamId, "removal");
  return { ok: true };
}
