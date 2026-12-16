// One Chats list for private and group conversations (owner rule, Dec 15 2026): the two kinds keep their own
// reads and rules; this file only decides order, names, search and the two counters every screen shows.
import type { InboxThread } from "@/lib/inbox";
import type { GroupSummary } from "@/lib/groupChat";

export type ChatRow =
  | { kind: "dm"; key: string; at: string | null; unread: number; muted: boolean; thread: InboxThread }
  | { kind: "group"; key: string; at: string | null; unread: number; muted: boolean; group: GroupSummary };

/** Group conversations are always named "<name> (Group)" in the shared list. */
export const groupListName = (name: string): string => `${name.trim() || "Group"} (Group)`;

/** Private and joined group conversations together, newest activity first. Invitations are never listed here. */
export function mergeChats(threads: readonly InboxThread[], groups: readonly GroupSummary[], showArchived = false): ChatRow[] {
  const rows: ChatRow[] = [];
  if (!showArchived) for (const t of threads) rows.push({ kind: "dm", key: `dm:${t.uid}`, at: (t.msg?.created_at as string | undefined) ?? null, unread: Math.max(0, t.unread), muted: t.muted, thread: t });
  for (const g of groups) {
    if (g.status !== "active" || g.archived !== showArchived) continue;
    rows.push({ kind: "group", key: `group:${g.group_id}`, at: g.last_message_at, unread: Math.max(0, g.unread), muted: g.muted, group: g });
  }
  // A conversation nobody has written in yet sorts after every conversation that has activity.
  return rows.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "") || a.key.localeCompare(b.key));
}

/** The preview line under a conversation name; group previews name who wrote the message. */
export function chatPreview(row: ChatRow, unsentText: string): string {
  if (row.kind === "dm") return row.thread.msg?.deleted_at ? unsentText : String(row.thread.msg?.content ?? "");
  const g = row.group;
  if (g.last_message === "") return unsentText;
  if (!g.last_message) return "";
  return `${g.last_sender ? `@${g.last_sender}: ` : ""}${g.last_message}`;
}

/** Search across both kinds: name or username, group description and the latest message. */
export function chatMatches(row: ChatRow, query: string): boolean {
  const q = query.trim().replace(/^@/, "").toLocaleLowerCase();
  if (!q) return true;
  const text = row.kind === "dm"
    ? `${row.thread.profile?.username ?? ""} ${row.thread.profile?.display_name ?? ""} ${row.thread.msg?.deleted_at ? "" : row.thread.msg?.content ?? ""}`
    : `${row.group.name} ${row.group.description} ${row.group.last_sender ?? ""} ${row.group.last_message ?? ""}`;
  return text.toLocaleLowerCase().includes(q);
}

/**
 * The two numbers Messages shows everywhere. Chats = unread private + unread group messages (muted and archived
 * conversations are already left out by their own reads). Requests = waiting message requests + group invitations.
 * Never negative; a screen hides a counter that is zero.
 */
export function chatCounts(c: { dm: number; groups: number; requests: number; invitations: number }): { chats: number; requests: number } {
  const n = (v: number) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { chats: n(c.dm) + n(c.groups), requests: n(c.requests) + n(c.invitations) };
}

export const countLabel = (n: number): string => (n > 99 ? "99+" : String(n));

/** Short activity time for a list row: clock time today, weekday this week, otherwise the date. */
export function listTime(iso: string | null | undefined, now: Date = new Date(), locale?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days > 0 && days < 6) return d.toLocaleDateString(locale, { weekday: "short" });
  return d.toLocaleDateString(locale, d.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}
