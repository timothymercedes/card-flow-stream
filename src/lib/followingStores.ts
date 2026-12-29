// Following Stores: commercial activity from the stores a member explicitly follows.
// The database decides what is visible; these helpers only read and label what it returns.
export const STORE_FILTERS = ["all", "new_arrivals", "price_drops", "store_updates", "live_shows"] as const;
export type StoreFilter = (typeof STORE_FILTERS)[number];
export const STORE_FILTER_LABELS: Record<StoreFilter, string> = {
  all: "All Activity", new_arrivals: "New Arrivals", price_drops: "Price Drops", store_updates: "Store Updates", live_shows: "Live Shows",
};
export type StoreCardKind = "new_arrivals" | "price_drop" | "restock" | "store_update" | "live_show";
export type StoreCardItem = { id: string; title: string; image: string | null; price: number | null; auction: boolean; sold: boolean };
export type StoreCard = {
  id: string; kind: StoreCardKind; sellerId: string; username: string; shopName: string; logo: string | null; banner: string | null;
  createdAt: string; title: string | null; image: string | null; count: number; items: StoreCardItem[]; unread: boolean;
  /** The page this card opens: a listing, a show, a live room or the store itself. */
  target: { type: "listing" | "show" | "live" | "store"; id: string };
  oldPrice: number | null; newPrice: number | null; firstPublication: boolean; scheduledFor: string | null; liveNow: boolean; sold: boolean; flex: boolean;
};
export const STORE_ALERT_KEYS = ["notify_on_live", "notify_new_listing", "notify_auction_start", "notify_promotions", "notify_price_drop", "notify_store_update"] as const;
export type StoreAlertKey = (typeof STORE_ALERT_KEYS)[number];
export type StoreAlerts = Record<StoreAlertKey, boolean>;
export const DEFAULT_STORE_ALERTS: StoreAlerts = { notify_on_live: true, notify_new_listing: true, notify_auction_start: true, notify_promotions: true, notify_price_drop: true, notify_store_update: true };
export const STORE_ALERT_LABELS: Record<StoreAlertKey, string> = {
  notify_on_live: "Goes live", notify_new_listing: "Lists new items", notify_auction_start: "Starts auctions",
  notify_promotions: "Posts promotions", notify_price_drop: "Lowers a price", notify_store_update: "Updates the store",
};
export type FollowedStore = { id: string; username: string; shopName: string; logo: string | null; alerts: StoreAlerts };

const KINDS: readonly StoreCardKind[] = ["new_arrivals", "price_drop", "restock", "store_update", "live_show"];
const HANDLE = /^[A-Za-z0-9._-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => { const n = typeof v === "number" ? v : typeof v === "string" && v ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };
/** Only https pictures are shown; anything else is left out. */
export const safeStoreImage = (v: unknown): string | null => { const s = str(v); return s && /^https:\/\//.test(s) && s.length <= 2000 ? s : null; };

function target(kind: StoreCardKind, href: string | null, username: string): StoreCard["target"] | null {
  const m = href ? /^\/(market|shows|live)\/([0-9a-f-]{36})$/i.exec(href) : null;
  if (m && UUID.test(m[2]!)) return { type: m[1] === "market" ? "listing" : m[1] === "shows" ? "show" : "live", id: m[2]! };
  if (kind === "price_drop" || kind === "restock") return null;
  return { type: "store", id: username };
}

/** Reads the server's cards; a card with an unknown kind, store name or destination is dropped rather than guessed. */
export function readStoreCards(value: unknown): StoreCard[] {
  const out: StoreCard[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const r = obj(raw); const kind = r["kind"] as StoreCardKind; const username = str(r["username"]); const id = str(r["id"]); const createdAt = str(r["created_at"]);
    if (!KINDS.includes(kind) || !username || !HANDLE.test(username) || !id || !createdAt || !str(r["seller_id"])) continue;
    const to = target(kind, str(r["href"]), username); if (!to) continue;
    const detail = obj(r["detail"]);
    const items: StoreCardItem[] = (Array.isArray(r["items"]) ? r["items"] : []).map(obj).filter(i => UUID.test(String(i["id"] ?? "")))
      .map(i => ({ id: String(i["id"]), title: str(i["title"]) ?? "", image: safeStoreImage(i["image"]), price: num(i["price"]), auction: i["auction"] === true, sold: i["sold"] === true }));
    out.push({ id, kind, sellerId: String(r["seller_id"]), username, shopName: str(r["shop_name"])?.trim() || `@${username}`, logo: safeStoreImage(r["logo"]), banner: safeStoreImage(r["banner"]),
      createdAt, title: str(r["title"]), image: safeStoreImage(r["image"]), count: Math.max(0, Math.trunc(num(r["item_count"]) ?? 0)), items, unread: r["unread"] === true, target: to,
      oldPrice: num(detail["old_price"]), newPrice: num(detail["new_price"]), firstPublication: detail["first"] === true, scheduledFor: str(detail["scheduled_for"]), liveNow: detail["live"] === true,
      sold: detail["sold"] === true, flex: detail["flex"] === true });
  }
  return out;
}

export function readFollowedStores(value: unknown): FollowedStore[] {
  const out: FollowedStore[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const r = obj(raw); const username = str(r["username"]); const id = str(r["id"]);
    if (!id || !username || !HANDLE.test(username)) continue;
    out.push({ id, username, shopName: str(r["shop_name"])?.trim() || `@${username}`, logo: safeStoreImage(r["logo"]),
      alerts: Object.fromEntries(STORE_ALERT_KEYS.map(k => [k, r[k] !== false])) as StoreAlerts });
  }
  return out;
}

/** Whole-percent saving of a price drop, or null when the figures do not describe a real drop. */
export function priceDropPercent(oldPrice: number | null, newPrice: number | null): number | null {
  if (oldPrice === null || newPrice === null || oldPrice <= 0 || newPrice <= 0 || newPrice >= oldPrice) return null;
  return Math.round(((oldPrice - newPrice) / oldPrice) * 100);
}
export const storeMoney = (v: number | null): string | null => (v === null ? null : `$${v.toFixed(2)}`);
