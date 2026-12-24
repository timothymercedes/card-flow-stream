/** Where the retired opt-in was saved; kept so saving other alert choices never drops a member's stored value. */
export const LIVE_NOTICE_KEY = "live_participation";

/**
 * Join and leave lines always carry the member's username (Owner rule, Dec 24 2026): there is no opt-in and no
 * way to appear as "Someone". An entry without a real name (an old open page, or a name still loading) is not
 * announced until the name arrives.
 */
export function liveNoticeMember(key: string, entries: readonly { username?: unknown }[]) {
  const name = entries.find((entry) => typeof entry.username === "string" && entry.username !== "" && entry.username !== "viewer")?.username;
  return { key, name: typeof name === "string" ? name : "", quiet: false };
}
