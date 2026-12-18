import { useEffect, useSyncExternalStore } from "react";
import type { ActivityState } from "@/lib/memberActivity";
import { memberActivityState, memberLastSeen, memberLiveShow, subscribeMemberActivity, watchMemberActivity } from "@/lib/memberActivityStore";

const none = (): ActivityState => "none";

/** The live activity status of one member, shared with every other picture of them on the page. */
export function useMemberActivity(userId: string | null | undefined): { state: ActivityState; liveShowId: string | null; lastSeen: string | null } {
  useEffect(() => (userId ? watchMemberActivity(userId) : undefined), [userId]);
  const state = useSyncExternalStore(subscribeMemberActivity, () => memberActivityState(userId), none);
  return { state, liveShowId: state === "live" ? memberLiveShow(userId) : null, lastSeen: state === "none" ? null : memberLastSeen(userId) };
}
