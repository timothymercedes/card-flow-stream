import { z } from "zod";

/** Sharing a community post. A share is always a pointer to the original: nothing about the post is copied. */
export const shareSource = z.enum(["feed", "personal"]);
export type ShareSource = z.infer<typeof shareSource>;
export const shareTarget = z.object({ source: shareSource, postId: z.string().uuid() });
export const SHARE_CHANNELS = ["message", "link", "external"] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

export const SHARE_SITE = "https://pullbidlive.com";
const KIND: Record<ShareSource, "feed" | "profile"> = { feed: "feed", personal: "profile" };
export const shareKind = (source: ShareSource) => KIND[source];
export const sourceOfKind = (kind: string): ShareSource | null => (kind === "feed" ? "feed" : kind === "profile" ? "personal" : null);

/** One stable address per post. It names the post only: no account details and nothing from the post itself. */
export function postSharePath(source: ShareSource, postId: string) { return `/post/${KIND[source]}/${postId}`; }
export function postShareUrl(source: ShareSource, postId: string, origin: string = SHARE_SITE) { return `${origin.replace(/\/+$/, "")}${postSharePath(source, postId)}`; }

/** The text stored in a private message. Author, caption and picture are never stored: each reader's card is built from what that reader may see. */
export function sharedPostMessage(url: string) { return `Shared a post with you\n${url}`; }

const TRUSTED_HOSTS = ["pullbidlive.com", "www.pullbidlive.com", "card-flow-stream.lovable.app"];
const LINK = /https?:\/\/([a-z0-9.-]+(?::\d+)?)\/post\/(feed|profile)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![\w-])/i;
/** Finds a PullBid post link in message text. Links to other sites never become a post card. */
export function parseSharedPostLink(text: string | null | undefined, currentHost?: string | null): { source: ShareSource; postId: string } | null {
  const m = LINK.exec(text ?? "");
  if (!m) return null;
  const host = (m[1] ?? "").toLowerCase();
  if (!TRUSTED_HOSTS.includes(host) && host !== (currentHost ?? "").toLowerCase()) return null;
  const source = sourceOfKind((m[2] ?? "").toLowerCase());
  return source ? { source, postId: (m[3] ?? "").toLowerCase() } : null;
}

export function shareExcerpt(caption: string | null | undefined, max = 140) {
  const text = (caption ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export type SharedPostCard =
  | { available: true; source: ShareSource; postId: string; authorId: string; authorUsername: string; caption: string; createdAt: string; allowComments: boolean; mine: boolean; imageUrl: string | null; media: { id: string; kind: "image" | "video" }[] }
  | { available: false };
/** repostEnabled is false until the repost records exist in the database; the menu then offers no Repost at all. */
export type ShareState = { repostEnabled: boolean; reposted: boolean; repostCount: number | null };
export const SHARE_STATE_OFF: ShareState = { repostEnabled: false, reposted: false, repostCount: null };

/** What the menu shows straight after a tap; one member counts once however often they tap. */
export function applyRepostChoice(state: ShareState, on: boolean): ShareState {
  if (!state.repostEnabled || state.reposted === on) return state;
  const count = state.repostCount === null ? null : Math.max(0, state.repostCount + (on ? 1 : -1));
  return { ...state, reposted: on, repostCount: count };
}

export type RepostEntry = { id: string; reposterId: string; reposterUsername: string; createdAt: string; mine: boolean; source: ShareSource; postId: string; card: SharedPostCard };
