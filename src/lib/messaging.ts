import { canEditOwn } from "@/lib/messageRules";
// Client-safe messaging rules shared by private messages and live chat.
// The database enforces the same limits; these only give instant feedback.

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"] as const;
export const EMOJI_PALETTE = [
  "😀", "😂", "🥹", "😍", "😎", "🤔", "😮", "😢", "😡", "🥳", "🙏", "👏",
  "👍", "👎", "💪", "🤝", "👀", "🔥", "💯", "✨", "🎉", "❤️", "💔", "💸",
  "📦", "🚚", "🏆", "⭐", "✅", "❌", "⏰", "🎁", "🛒", "🃏", "👟", "💎",
] as const;

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u;
/** True when the text is nothing but emoji (shown larger, no bubble). */
export function isEmojiOnly(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  if (!t || t.length > 24 || /^[\d\s#*]+$/.test(t)) return false;
  return EMOJI_ONLY.test(t) && /\p{Extended_Pictographic}/u.test(t);
}

export type ThemeKey = "default" | "midnight" | "sunset" | "forest" | "ocean" | "paper";
export const CONVERSATION_THEMES: Record<ThemeKey, { label: string; background: string; mine: string; theirs: string }> = {
  default: { label: "Classic", background: "bg-background", mine: "bg-primary text-primary-foreground", theirs: "bg-card text-foreground" },
  midnight: { label: "Midnight", background: "bg-linear-to-b from-slate-950 to-indigo-950", mine: "bg-indigo-500 text-white", theirs: "bg-slate-800 text-slate-50" },
  sunset: { label: "Sunset", background: "bg-linear-to-b from-orange-950 to-rose-950", mine: "bg-orange-500 text-white", theirs: "bg-rose-900/80 text-rose-50" },
  forest: { label: "Forest", background: "bg-linear-to-b from-emerald-950 to-teal-950", mine: "bg-emerald-500 text-white", theirs: "bg-emerald-900/80 text-emerald-50" },
  ocean: { label: "Ocean", background: "bg-linear-to-b from-sky-950 to-cyan-950", mine: "bg-sky-500 text-white", theirs: "bg-sky-900/80 text-sky-50" },
  paper: { label: "Paper", background: "bg-stone-100", mine: "bg-stone-800 text-stone-50", theirs: "bg-white text-stone-900 ring-1 ring-stone-200" },
};
export function themeFor(key: string | null | undefined) {
  return CONVERSATION_THEMES[(key && key in CONVERSATION_THEMES ? key : "default") as ThemeKey];
}

export type AttachmentKind = "image" | "video" | "document" | "voice";
const MB = 1024 * 1024;
export const ATTACHMENT_RULES: Record<AttachmentKind, { mimes: string[]; maxBytes: number; label: string }> = {
  image: { mimes: ["image/jpeg", "image/png", "image/webp", "image/gif"], maxBytes: 10 * MB, label: "Photos up to 10 MB" },
  video: { mimes: ["video/mp4", "video/quicktime", "video/webm"], maxBytes: 50 * MB, label: "Videos up to 50 MB" },
  document: { mimes: ["application/pdf"], maxBytes: 10 * MB, label: "PDF documents up to 10 MB" },
  voice: { mimes: ["audio/webm", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/aac"], maxBytes: 10 * MB, label: "Voice messages up to 2 minutes" },
};
export const MAX_VOICE_SECONDS = 120;
export const ATTACHMENT_ACCEPT = [...ATTACHMENT_RULES.image.mimes, ...ATTACHMENT_RULES.video.mimes, ...ATTACHMENT_RULES.document.mimes].join(",");

export function attachmentKindOf(mime: string): AttachmentKind | null {
  const m = mime.toLowerCase().split(";")[0].trim();
  return (Object.keys(ATTACHMENT_RULES) as AttachmentKind[]).find((k) => ATTACHMENT_RULES[k].mimes.includes(m)) ?? null;
}
/** Returns the reason a file is refused, or null when it may be sent. */
export function attachmentProblem(file: { type: string; size: number }, allow: AttachmentKind[] = ["image", "video", "document"]): string | null {
  const kind = attachmentKindOf(file.type);
  if (!kind || !allow.includes(kind)) return "This file type can't be sent. Photos, videos and PDF documents only.";
  if (file.size <= 0) return "This file is empty.";
  if (file.size > ATTACHMENT_RULES[kind].maxBytes) return `Too large. ${ATTACHMENT_RULES[kind].label}.`;
  return null;
}
const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
  "audio/webm": "webm", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/aac": "aac",
};
/** Random storage name: never the original file name, so nothing sensitive or executable reaches storage. */
export function attachmentObjectName(mime: string): string {
  const id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^a-z0-9]/gi, "");
  return `${id}.${EXT[mime.toLowerCase().split(";")[0].trim()] ?? "bin"}`;
}

/** File signatures checked before any attachment is served. */
export function sniffMime(bytes: Uint8Array): string | null {
  const b = bytes; const s = (o: number, t: string) => t.split("").every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && s(1, "PNG")) return "image/png";
  if (s(0, "GIF8")) return "image/gif";
  if (s(0, "RIFF") && s(8, "WEBP")) return "image/webp";
  if (s(0, "%PDF")) return "application/pdf";
  if (s(4, "ftyp")) return "iso-media"; // mp4, mov, m4a
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm"; // webm video or audio
  if (s(0, "OggS")) return "audio/ogg";
  if (s(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return null;
}
export function sniffMatches(declared: string, bytes: Uint8Array): boolean {
  const d = declared.toLowerCase().split(";")[0].trim(); const found = sniffMime(bytes);
  if (!found) return false;
  if (found === "iso-media") return ["video/mp4", "video/quicktime", "audio/mp4", "audio/aac"].includes(d);
  if (found === "webm") return ["video/webm", "audio/webm"].includes(d);
  if (found === "audio/mpeg") return ["audio/mpeg", "audio/aac"].includes(d);
  return found === d;
}

const OWN_HOSTS = /(^|\.)pullbidlive\.com$/i;
const LINK = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
/** Links to other sites found in a message (PullBid Live links are not counted). */
export function outsideLinks(text: string | null | undefined): string[] {
  return ((text ?? "").match(LINK) ?? []).filter((raw) => {
    try { return !OWN_HOSTS.test(new URL(raw.startsWith("http") ? raw : `https://${raw}`).hostname); } catch { return true; }
  });
}
export function safetyNotice(flag: string | null | undefined): string | null {
  if (flag === "off_platform") return "Be careful: this message mentions paying or chatting outside PullBid Live. Purchases outside checkout are not protected.";
  if (flag === "new_account_link") return "Be careful: this link was sent by a brand-new account. Don't enter passwords or payment details on other sites.";
  if (flag === "link") return "This message has a link to another site. Only open links you trust.";
  return null;
}

export type ReceiptState = "sending" | "sent" | "delivered" | "read";
/** What the sender may see. "read" only appears when the database recorded it, which requires both people to keep receipts on. */
export function receiptState(m: { _optimistic?: boolean; delivered_at?: string | null; read?: boolean | null; read_at?: string | null }): ReceiptState {
  if (m._optimistic) return "sending";
  if (m.read && m.read_at) return "read";
  if (m.delivered_at) return "delivered";
  return "sent";
}

export function lastActiveLabel(p: { online?: boolean; last_active_at?: string | null } | null | undefined, now = Date.now()): string | null {
  if (!p?.last_active_at) return null;
  if (p.online) return "Online";
  const mins = Math.max(1, Math.round((now - new Date(p.last_active_at).getTime()) / 60000));
  if (mins < 60) return `Active ${mins}m ago`;
  if (mins < 60 * 24) return `Active ${Math.round(mins / 60)}h ago`;
  return `Active ${Math.round(mins / 1440)}d ago`;
}

/** Three minutes from the original sent time (owner rule, Dec 9 2026); one rule for private and group messages in messageRules.ts. */
export function canEdit(m: { created_at: string; kind?: string | null; deleted_at?: string | null }, now = Date.now()): boolean {
  return canEditOwn(m, now);
}

/** Events a member can tune per channel in notification settings. */
export const NOTIFY_EVENTS = [
  { key: "dm", label: "New private messages" },
  { key: "group", label: "New group messages" },
  { key: "reply", label: "Replies to you" },
  { key: "mention", label: "Mentions (@you)" },
  { key: "comment", label: "Comments on your posts" },
  { key: "reaction", label: "Reactions" },
  { key: "live_start", label: "Sellers you follow go live" },
] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number]["key"];
export type NotifyChannel = "push" | "email" | "sms";
const CHANNEL_DEFAULTS: Record<NotifyChannel, boolean> = { push: true, email: false, sms: false };
export function eventChannelOn(prefs: unknown, event: NotifyEvent, channel: NotifyChannel): boolean {
  const v = (prefs as Record<string, Record<string, unknown>> | null | undefined)?.[event]?.[channel];
  return typeof v === "boolean" ? v : CHANNEL_DEFAULTS[channel];
}

/** @usernames mentioned in a comment, lower-cased, at most five. */
export function mentionedUsernames(text: string | null | undefined): string[] {
  const found = new Set<string>();
  for (const m of (text ?? "").matchAll(/(^|[^\w@])@([a-z0-9_.]{2,30})\b/gi)) found.add(m[2].toLowerCase());
  return [...found].slice(0, 5);
}

/** True when the database has not received the communications update yet (missing column, table or function). */
export function isMissingSchema(error: { code?: string; message?: string } | null | undefined): boolean {
  const c = error?.code ?? ""; const m = error?.message ?? "";
  return ["PGRST202", "PGRST204", "PGRST205", "42703", "42P01", "42883"].includes(c) || /schema cache|does not exist/i.test(m);
}
export const NOT_READY_MSG = "This feature turns on after the pending database update is approved.";

/** A group file may be opened only by a member who is active in a group that is still open. */
export function groupFileAllowed(memberStatus: string | null | undefined, closedAt: string | null | undefined): boolean {
  return memberStatus === "active" && closedAt === null;
}

/** A private show's chat photo may be opened only by its host or a currently admitted co-host while the show is live. */
export function privateShowPhotoAllowed(
  show: { is_private?: boolean | null; seller_id?: string | null; status?: string | null; is_active?: boolean | null } | null | undefined,
  viewerId: string | null | undefined,
  admitted: boolean,
): boolean {
  if (!show) return false;
  if (!show.is_private) return true;
  if (!viewerId) return false;
  if (viewerId === show.seller_id) return true;
  return admitted && show.status === "live" && show.is_active === true;
}

/**
 * Chats lists a conversation once it is accepted, is about an order, or while the member's own request is still waiting.
 * A conversation that holds messages but has no request of any kind was let through by the database itself
 * (staff, buyer and seller of an order, official notices), so it is listed too; a declined or waiting request still hides it.
 */
export function showsInChats(c: { accepted: boolean; aboutOrder: boolean; iSentPendingRequest: boolean; noRequestOnRecord?: boolean }): boolean {
  return c.accepted || c.aboutOrder || c.iSentPendingRequest || c.noRequestOnRecord === true;
}

type FollowRow = { follower_id: string; followee_id: string };

/** Two members who follow each other. */
export function isMutualFollow(rows: FollowRow[], me: string, other: string): boolean {
  return rows.some((r) => r.follower_id === me && r.followee_id === other) && rows.some((r) => r.follower_id === other && r.followee_id === me);
}

/**
 * What a member may do in a conversation given the request between the two.
 * Members who follow each other, or whose conversation is already under way (requestAnswered), need no request:
 * pass true as `mutual` and one still waiting is accepted on the receiving side (acceptNow)
 * and never shown as waiting on the sending side. A declined request stays declined.
 */
export function requestState(req: { status: string; sender_id: string } | null | undefined, me: string, mutual: boolean): { canSend: boolean; waiting: boolean; acceptNow: boolean } {
  if (!req || req.status === "accepted") return { canSend: true, waiting: false, acceptNow: false };
  if (req.status !== "pending") return { canSend: false, waiting: false, acceptNow: false };
  if (req.sender_id === me) return { canSend: true, waiting: !mutual, acceptNow: false };
  return { canSend: mutual, waiting: false, acceptNow: mutual };
}

/**
 * A request is already answered once the member it was sent to has written to its sender:
 * that conversation is under way (buyer and seller of an order, staff, or earlier history), so nobody is asked again.
 */
export function requestAnswered(req: { sender_id: string; recipient_id: string }, messages: { sender_id: string; recipient_id: string }[]): boolean {
  return messages.some((m) => m.sender_id === req.recipient_id && m.recipient_id === req.sender_id);
}
