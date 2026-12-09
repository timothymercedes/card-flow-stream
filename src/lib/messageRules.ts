// Rules shared by private and group conversations (owner directive, Dec 9 2026): the three-minute edit and
// unsend limits, which actions a message offers, compact time and delivery labels, and which notices belong
// to Chat instead of the general bell. The database enforces the limits; these only decide what is shown.
// No imports on purpose: the isolated rehearsal runs this exact file.

export const MESSAGE_EDIT_SECONDS = 180;
export const MESSAGE_UNSEND_SECONDS = 180;

type Timed = { created_at: string; deleted_at?: string | null; kind?: string | null; _optimistic?: boolean };
const isText = (kind: string | null | undefined) => !kind || kind === "text" || kind === "emoji";

/** True while fewer than `seconds` have passed since the message was first sent. Editing never moves this. */
export function withinWindow(createdAt: string, seconds: number, now = Date.now()): boolean {
  const sent = new Date(createdAt).getTime();
  return Number.isFinite(sent) && now - sent < seconds * 1000;
}
export const canEditOwn = (m: Timed, now = Date.now()) => !m.deleted_at && !m._optimistic && isText(m.kind) && withinWindow(m.created_at, MESSAGE_EDIT_SECONDS, now);
export const canUnsendOwn = (m: Timed, now = Date.now()) => !m.deleted_at && !m._optimistic && m.kind !== "system" && withinWindow(m.created_at, MESSAGE_UNSEND_SECONDS, now);
/** When the edit and unsend choices of this message disappear (they share one deadline). */
export const windowEndsAt = (createdAt: string) => new Date(createdAt).getTime() + MESSAGE_EDIT_SECONDS * 1000;

export type MessageAction = "reply" | "copy" | "edit" | "forward" | "react" | "pin" | "info" | "delete_for_me" | "unsend" | "remove" | "report";
export type ActionInput = Timed & {
  own: boolean;
  /** Text a member could copy or forward; empty for photos, voice and unsent messages. */
  text: string;
  /** Group owners and administrators. */
  canPin?: boolean; canModerate?: boolean;
  /** False while a reply is impossible (blocked, request not accepted, left the group). */
  canReply?: boolean;
};
/** The actions one message offers, in menu order. Only what this member may really do is listed. */
export function messageActions(m: ActionInput, now = Date.now()): MessageAction[] {
  if (m._optimistic || m.kind === "system") return [];
  if (m.deleted_at) return ["delete_for_me"];
  const out: MessageAction[] = [];
  if (m.canReply !== false) out.push("reply");
  if (m.text.trim()) out.push("copy");
  if (m.own && canEditOwn(m, now)) out.push("edit");
  if (m.text.trim() && (isText(m.kind) || m.kind === "share")) out.push("forward");
  if (m.canReply !== false) out.push("react");
  if (m.canPin) out.push("pin");
  out.push("info", "delete_for_me");
  if (m.own && canUnsendOwn(m, now)) out.push("unsend");
  if (!m.own && m.canModerate) out.push("remove");
  if (!m.own) out.push("report");
  return out;
}
export const ACTION_LABEL: Record<MessageAction, string> = {
  reply: "Reply", copy: "Copy", edit: "Edit", forward: "Forward", react: "React", pin: "Pin", info: "Message information",
  delete_for_me: "Delete for me", unsend: "Unsend for everyone", remove: "Remove for everyone", report: "Report",
};

// ---- Compact time labels -----------------------------------------------------------------------------------

type TimeOpts = { locale?: string | undefined; timeZone?: string | undefined };
const fmt = (o: TimeOpts, f: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(o.locale, o.timeZone ? { ...f, timeZone: o.timeZone } : f);
/** The calendar day of a message in the member's own time zone, as YYYY-MM-DD. */
export function dayKey(iso: string, o: TimeOpts = {}): string {
  const p = fmt({ locale: "en-CA", timeZone: o.timeZone }, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
/** "Today", "Yesterday" or the date, for the separator between two calendar days. */
export function dayLabel(iso: string, now = Date.now(), o: TimeOpts = {}): string {
  const day = dayKey(iso, o);
  if (day === dayKey(new Date(now).toISOString(), o)) return "Today";
  if (day === dayKey(new Date(now - 86_400_000).toISOString(), o)) return "Yesterday";
  const sameYear = day.slice(0, 4) === dayKey(new Date(now).toISOString(), o).slice(0, 4);
  return fmt(o, sameYear ? { weekday: "short", month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" }).format(new Date(iso));
}
export const timeLabel = (iso: string, o: TimeOpts = {}) => fmt(o, { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export const stampLabel = (iso: string, o: TimeOpts = {}) => fmt(o, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
/** Whether a day separator goes above this message. */
export const startsNewDay = (iso: string, previousIso: string | null | undefined, o: TimeOpts = {}) => !previousIso || dayKey(iso, o) !== dayKey(previousIso, o);

// ---- Delivery and read marks: only what was really recorded ------------------------------------------------

export type Receipt = "sending" | "sent" | "delivered" | "read";
export type MemberReceipt = { delivered_at: string | null; read_at: string | null };
/**
 * A group message is delivered once every other member's device received it, and read once every other
 * member opened it AND shares read receipts. With nobody else in the group it stays "sent".
 */
export function groupReceipt(createdAt: string, others: readonly MemberReceipt[], optimistic = false): Receipt {
  if (optimistic) return "sending";
  if (!others.length) return "sent";
  const reached = (at: string | null) => !!at && at >= createdAt;
  if (others.every((o) => reached(o.read_at))) return "read";
  if (others.every((o) => reached(o.delivered_at) || reached(o.read_at))) return "delivered";
  return "sent";
}
export type InfoLine = { label: string; value: string };
/** The lines of the small information popover; a time that was never recorded is simply left out. */
export function receiptLines(t: { sent: string; delivered?: string | null; read?: string | null; edited?: string | null }, o: TimeOpts = {}): InfoLine[] {
  const out: InfoLine[] = [{ label: "Sent", value: stampLabel(t.sent, o) }];
  if (t.delivered) out.push({ label: "Delivered", value: stampLabel(t.delivered, o) });
  if (t.read) out.push({ label: "Read", value: stampLabel(t.read, o) });
  if (t.edited) out.push({ label: "Last edited", value: stampLabel(t.edited, o) });
  return out;
}

// ---- Messaging alerts are separate from general notifications ----------------------------------------------

/** Private messages, group messages, invitations, message replies, reactions and group mentions belong to Chat. */
export function isMessagingNotice(n: { type?: string | null; link?: string | null }): boolean {
  const type = (n.type ?? "").toLowerCase();
  return type === "message" || type === "dm" || (n.link ?? "").toLowerCase().startsWith("/messages");
}
/** The Chat badge: unread private messages, unread group messages, waiting invitations and unread reaction alerts. */
export function chatBadge(c: { dm: number; groups: number; invitations: number; alerts: number }): number {
  return Math.max(0, c.dm) + Math.max(0, c.groups) + Math.max(0, c.invitations) + Math.max(0, c.alerts);
}
/** A messaging alert that no unread-message count already covers (a reaction to, or reply about, a message already read). */
export const isExtraChatAlert = (n: { type?: string | null; link?: string | null }) =>
  isMessagingNotice(n) && ["like", "reaction", "reply"].includes((n.type ?? "").toLowerCase());

// ---- Message sound ------------------------------------------------------------------------------------------

export type SoundPrefs = { event_prefs?: unknown; quiet_start?: string | null; quiet_end?: string | null; timezone?: string | null };
/** True inside the member's quiet hours (Do Not Disturb is a quiet window covering the whole day). A window may cross midnight. */
export function inQuietWindow(start: string | null | undefined, end: string | null | undefined, nowHHMM: string): boolean {
  if (!start || !end) return false;
  const s = start.slice(0, 5), e = end.slice(0, 5);
  return s <= e ? nowHHMM >= s && nowHHMM <= e : nowHHMM >= s || nowHHMM <= e;
}
/** The member's own switch for the message chime; on unless they turned it off. */
export function messageSoundOn(eventPrefs: unknown): boolean {
  return (eventPrefs as { chat?: { sound?: unknown } } | null | undefined)?.chat?.sound !== false;
}
export function messageSoundAllowed(p: SoundPrefs, now = new Date()): boolean {
  if (!messageSoundOn(p.event_prefs)) return false;
  let hhmm: string;
  try { hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: p.timezone || "UTC", hour: "2-digit", minute: "2-digit", hour12: false }).format(now); }
  catch { return true; }
  return !inQuietWindow(p.quiet_start, p.quiet_end, hhmm);
}
