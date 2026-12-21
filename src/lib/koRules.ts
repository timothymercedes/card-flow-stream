import { LIVE_NOTICE_KEY } from "@/lib/liveNoticePreference";
import type { Json } from "@/integrations/supabase/types";

/** K.O. rules shared by the host panel and the show page. */
export const KO_HOST_DESCRIPTION = "KickOut (K.O.) sends the viewers in your live room to another live show and then ends your show. Choose up to 3 public live destinations and an optional goodbye message. With several destinations, viewers can choose; otherwise they move to the featured show after the countdown. Accepting a request adds a destination—it does not start the KickOut. Your saved Accept KickOut Requests choice carries over to your next shows.";
export const KO_VIEWER_DESCRIPTION = "KickOut (K.O.) is a handoff to another live show—not a ban. When your host starts one, you see a send-off notice. With several destinations you can pick a show; after the countdown you move to the featured show automatically.";
export const KO_MAX_DESTS = 3;
export const KO_MAX_SUGGESTIONS = 6;
export const KO_ACCEPT_KEY = "ko_requests";

/** The host's saved "Accept KickOut Requests" choice; null when they have never chosen. */
export function koAcceptSaved(prefs: unknown): boolean | null {
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return null;
  const choice = (prefs as Record<string, unknown>)[KO_ACCEPT_KEY];
  if (!choice || typeof choice !== "object" || Array.isArray(choice)) return null;
  const accept = (choice as Record<string, unknown>)["accept"];
  return typeof accept === "boolean" ? accept : null;
}
/** Adds the choice without touching any other saved setting. */
export function withKoAccept(prefs: Json, on: boolean): NonNullable<Json> {
  const current = prefs && typeof prefs === "object" && !Array.isArray(prefs) ? prefs : {};
  return { ...current, [KO_ACCEPT_KEY]: { accept: on } };
}
/** What the show should be set to: the saved choice wins; a host who never chose keeps the show as it is. */
export function koAcceptForShow(saved: boolean | null, showValue: boolean): boolean {
  return saved ?? showValue;
}

export type KoLiveHost = {
  stream_id: string; seller_id: string; username: string; avatar_url: string | null;
  title: string | null; category: string | null; viewers: number; accepts_requests: boolean; is_private: boolean;
};
export type KoSuggestionReason = "following" | "category" | "popular";
export type KoSuggestion = KoLiveHost & { reason: KoSuggestionReason };

/** A show viewers can be sent to: public, someone else's, and with a host name to show. */
export function koEligible(host: KoLiveHost, mySellerId: string): boolean {
  return !host.is_private && host.seller_id !== mySellerId && host.username.trim() !== "";
}

/** Suggested destinations: hosts you follow first, then the same category, then the busiest shows. */
export function rankKoSuggestions(hosts: readonly KoLiveHost[], opts: {
  mySellerId: string; followed: ReadonlySet<string>; category: string | null; chosen: ReadonlySet<string>;
}): KoSuggestion[] {
  const weight: Record<KoSuggestionReason, number> = { following: 0, category: 1, popular: 2 };
  return hosts
    .filter((h) => koEligible(h, opts.mySellerId) && !opts.chosen.has(h.stream_id))
    .map((h): KoSuggestion => ({
      ...h,
      reason: opts.followed.has(h.seller_id) ? "following" : opts.category && h.category === opts.category ? "category" : "popular",
    }))
    .sort((a, b) => weight[a.reason] - weight[b.reason] || b.viewers - a.viewers || a.username.localeCompare(b.username))
    .slice(0, KO_MAX_SUGGESTIONS);
}
export function koReasonLabel(reason: KoSuggestionReason): string {
  return reason === "following" ? "You follow" : reason === "category" ? "Same category" : "Live now";
}

/** Name or show-title search over the shows that are live right now. */
export function searchKoHosts(hosts: readonly KoLiveHost[], query: string, mySellerId: string): KoLiveHost[] {
  const q = query.trim().replace(/^@/, "").toLowerCase();
  const open = hosts.filter((h) => koEligible(h, mySellerId));
  if (!q) return open;
  return open.filter((h) => h.username.toLowerCase().includes(q) || (h.title ?? "").toLowerCase().includes(q));
}

export type KoRequestState = "can_request" | "sent" | "sign_in" | "not_accepting";
/** Any signed-in member may ask; a running show is not required. */
export function koRequestState(input: { memberId: string | null; target: Pick<KoLiveHost, "stream_id" | "accepts_requests">; pendingTo: ReadonlySet<string> }): KoRequestState {
  if (!input.memberId) return "sign_in";
  if (!input.target.accepts_requests) return "not_accepting";
  return input.pendingTo.has(input.target.stream_id) ? "sent" : "can_request";
}

/** Alert editors must never restore stale K.O. or Live announcement choices. */
export function preserveLiveChoices(edited: Record<string, unknown>, latest: Record<string, unknown> | null): Record<string, unknown> {
  const next = { ...edited };
  for (const key of [KO_ACCEPT_KEY, LIVE_NOTICE_KEY]) {
    delete next[key];
    if (latest && Object.prototype.hasOwnProperty.call(latest, key)) next[key] = latest[key];
  }
  return next;
}
