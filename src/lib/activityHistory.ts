import { normalizeDiscovery, type DiscoveryPreferences } from "./discoveryPreferences";
import { normalizeCommunityActivity, type CommunityActivityPreferences } from "./communityActivity";
import { normalizeFlex, type FlexPreferences } from "./flexPreferences";
// "Your Activity" history kept privately per member and mirrored through the account sync engine.
// Nothing here is readable by other members; account sync across devices waits for its own database approval.
export const MAX_VIEWED = 30;
export type ViewedKind = "product" | "store";
export type ViewedEntry = { kind: ViewedKind; id: string; title: string; image: string | null; at: number };
export type ActivityHistory = { tracking: boolean; viewed: ViewedEntry[]; discovery?: DiscoveryPreferences; communityActivity?: CommunityActivityPreferences; flex?: FlexPreferences };
export const EMPTY_HISTORY: ActivityHistory = { tracking: true, viewed: [] };
export const activityKey = (userId: string) => `pb-activity-${userId}`;

const KINDS: readonly string[] = ["product", "store"];
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Anything unreadable, oversized or unknown is dropped, so saved data can never break the page. */
export function normalizeHistory(saved: unknown): ActivityHistory {
  const s = (saved && typeof saved === "object" ? saved : {}) as { tracking?: unknown; viewed?: unknown; discovery?: unknown; communityActivity?: unknown; flex?: unknown };
  const seen = new Set<string>(); const viewed: ViewedEntry[] = [];
  for (const raw of Array.isArray(s.viewed) ? s.viewed : []) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const kind = r["kind"], id = text(r["id"], 80), title = text(r["title"], 140), at = Number(r["at"]);
    if (typeof kind !== "string" || !KINDS.includes(kind) || !id || !title || !Number.isFinite(at)) continue;
    const key = `${kind}:${id}`; if (seen.has(key)) continue; seen.add(key);
    const image = text(r["image"], 600);
    viewed.push({ kind: kind as ViewedKind, id, title, image: /^https:\/\//.test(image) ? image : null, at });
  }
  viewed.sort((a, b) => b.at - a.at);
  return { tracking: s.tracking !== false, viewed: viewed.slice(0, MAX_VIEWED), ...(s.discovery ? { discovery: normalizeDiscovery(s.discovery) } : {}), ...(s.communityActivity ? { communityActivity: normalizeCommunityActivity(s.communityActivity) } : {}), ...(s.flex ? { flex: normalizeFlex(s.flex) } : {}) };
}

/** Records a view at the top; nothing is recorded while the member has history switched off. */
export function addViewed(h: ActivityHistory, entry: Omit<ViewedEntry, "at">, now = Date.now()): ActivityHistory {
  if (!h.tracking) return h;
  return normalizeHistory({ ...h, tracking: true, viewed: [{ ...entry, at: now }, ...h.viewed.filter((v) => !(v.kind === entry.kind && v.id === entry.id))] });
}
export const removeViewed = (h: ActivityHistory, kind: ViewedKind, id: string): ActivityHistory => ({ ...h, viewed: h.viewed.filter((v) => !(v.kind === kind && v.id === id)) });
export const clearViewed = (h: ActivityHistory): ActivityHistory => ({ ...h, viewed: [] });
/** Switching history off also removes what was kept, so "off" never leaves a record behind. */
export const setTracking = (h: ActivityHistory, on: boolean): ActivityHistory => (on ? { ...h, tracking: true } : { ...h, tracking: false, viewed: [] });
