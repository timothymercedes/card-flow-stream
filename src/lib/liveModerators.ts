// A show's moderators: the record a host saves to promote a watcher, the badge a message carries, and the warning text.
// The database accepts a promotion only from the show's own host with a manual grant, so both are always sent.

export type LiveChatRole = "host" | "mod" | null;

/** The record saved when the host promotes a watcher. Leaving out the host made the database refuse every promotion. */
export function moderatorGrantRow(streamId: string, hostId: string, member: { id: string; username: string }) {
  return { stream_id: streamId, host_id: hostId, mod_user_id: member.id, mod_username: member.username, grant_source: "manual" as const };
}

/** Which badge a message's sender carries in this show. The host is never shown as a moderator. */
export function liveChatRole(userId: string | null | undefined, hostId: string | null | undefined, modIds: ReadonlySet<string>): LiveChatRole {
  if (!userId) return null;
  if (hostId && userId === hostId) return "host";
  return modIds.has(userId) ? "mod" : null;
}

/** The public warning a moderator or the host sends to one member. */
export function moderatorWarningText(username: string) {
  return `⚠️ @${username} this is a warning from the show's team. Please follow the chat rules or you may be muted or removed.`;
}

/** What the host sees when a promotion is refused. */
export function promotionProblem(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return null;
  if (error.code === "23505") return "That member is already on this show's team.";
  return error.message || "The promotion could not be saved. Try again.";
}
