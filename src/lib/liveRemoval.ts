// Removing a member from ONE live show (Owner rule, Dec 21 2026): a removal belongs to that show only, so the
// member can watch the host's next show; only the host's separate Block is permanent. The host or a moderator
// can let the member back in at any time. The latest recorded action for a member decides.
export type LiveAction = "mute" | "timeout" | "ban" | "unmute" | "unban";
export type LiveActionRow = { target_user_id: string; target_username?: string | null; action: string; expires_at?: string | null; created_at: string };
export type LiveRestriction = "removed" | "muted" | "timeout" | null;

export const REMOVED_TITLE = "You've been removed from this live";
export const REMOVED_BODY = "The host removed you from this show, so you can't watch, chat or bid here. This applies to this live only — you can still join other shows.";

const time = (a: LiveActionRow) => new Date(a.created_at).getTime();
const REMOVAL: readonly string[] = ["ban", "unban"];

/** The newest action per member within one family of actions (removal, or chat restriction). */
function latestOf(actions: readonly LiveActionRow[], family: (action: string) => boolean): Map<string, LiveActionRow> {
  const latest = new Map<string, LiveActionRow>();
  for (const a of actions) {
    if (!a || !a.target_user_id || !family(a.action)) continue;
    const before = latest.get(a.target_user_id);
    if (!before || time(a) >= time(before)) latest.set(a.target_user_id, a);
  }
  return latest;
}

/**
 * A removal lasts until the member is let back in: a later mute, timeout or unmute never lifts it (it used to,
 * which cleared the removed screen and dropped the member from the host's "let back in" list).
 */
export function liveRestriction(actions: readonly LiveActionRow[], userId: string | null | undefined, now: number): LiveRestriction {
  if (!userId) return null;
  if (latestOf(actions, (x) => REMOVAL.includes(x)).get(userId)?.action === "ban") return "removed";
  const a = latestOf(actions, (x) => !REMOVAL.includes(x)).get(userId);
  if (!a) return null;
  if (a.action === "mute") return "muted";
  if (a.action === "timeout" && a.expires_at && new Date(a.expires_at).getTime() > now) return "timeout";
  return null;
}

/** Members currently removed from this show, newest first, for the host's "let back in" list. */
export function removedMembers(actions: readonly LiveActionRow[]): { id: string; username: string; at: string }[] {
  const out: { id: string; username: string; at: string }[] = [];
  for (const [id, a] of latestOf(actions, (x) => REMOVAL.includes(x))) if (a.action === "ban") out.push({ id, username: a.target_username || "member", at: a.created_at });
  return out.sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());
}

/** The record of one action. The acting member is always named: without it the database refuses the row. */
export function liveActionRow(streamId: string, actorId: string, target: { id: string; username: string }, action: LiveAction, durationSec = 0, now = Date.now()) {
  return {
    stream_id: streamId, target_user_id: target.id, target_username: target.username, action, by_user_id: actorId,
    expires_at: action === "timeout" && durationSec > 0 ? new Date(now + durationSec * 1000).toISOString() : null,
  };
}

export function liveActionDone(action: LiveAction, username: string, durationSec = 0): string {
  if (action === "ban") return `@${username} was removed from this live`;
  if (action === "unban") return `@${username} can join this live again`;
  if (action === "mute") return `@${username} muted`;
  if (action === "unmute") return `@${username} unmuted`;
  return `@${username} timed out for ${Math.max(1, Math.round(durationSec / 60))} min`;
}
