// My Listings: status, filters, sorting and which actions a listing allows (pure, client-safe).
import { listingAvailability } from "./listingAvailability";
import { listingDepartment, MARKET_DEPARTMENTS } from "./marketplaceDepartments";
import { categoryLabel } from "./listingCategories";
import { categoryKey } from "./homeHeroLinks";
import type { ListingRow } from "./listingEditor";

export type MyStatus = "active" | "draft" | "paused" | "reserved" | "sold" | "expired" | "removed";
export const MY_STATUS_LABEL: Record<MyStatus, string> = { active: "Active", draft: "Draft", paused: "Paused", reserved: "Awaiting payment", sold: "Sold", expired: "Expired", removed: "Removed" };
/** Tabs shown, in order. Removed listings are kept for records but not listed. */
export const MY_STATUS_TABS = ["active", "draft", "paused", "reserved", "sold", "expired"] as const;

export function myStatus(l: ListingRow, now = Date.now()): MyStatus {
  const a = listingAvailability(l, now);
  if (a === "sold") return "sold";
  if (a === "reserved") return "reserved"; // an accepted offer held for its buyer until paid
  if (a === "cancelled") return "removed";
  if (a === "expired") return "expired";
  if (a === "available") return "active";
  return l.visibility === "private" && l.auction_status !== "draft" ? "paused" : "draft";
}

export const hasBids = (l: ListingRow) => !!l.is_auction && (!!l.top_bidder_id || Number(l.current_bid ?? 0) > Number(l.starting_bid ?? 0));

export type MyActions = { edit: boolean; view: boolean; share: boolean; renew: boolean; pause: boolean; resume: boolean; remove: boolean; publish: boolean };
/** A listing with bids, an accepted offer or a sale can't be paused, renewed or deleted from here. */
export function myActions(l: ListingRow, now = Date.now()): MyActions {
  const s = myStatus(l, now), bids = hasBids(l), market = (l.channel ?? "marketplace") === "marketplace";
  const open = s === "active" || s === "draft" || s === "paused" || s === "expired";
  return {
    edit: market && open, view: s === "active" || s === "sold" || s === "reserved", share: s === "active",
    renew: market && s === "expired" && !l.is_auction, pause: market && s === "active" && !bids, resume: market && s === "paused",
    remove: open && !bids, publish: market && s === "draft",
  };
}

export type SaleMethod = "buy_now" | "auction" | "offer" | "trade";
export const SALE_METHOD_LABEL: Record<SaleMethod, string> = { buy_now: "Buy Now", auction: "Auction", offer: "Make Offer", trade: "Trade" };
export function saleMethods(l: ListingRow): SaleMethod[] {
  const out: SaleMethod[] = [];
  if (Number(l.price ?? l.buy_now_price ?? 0) > 0) out.push("buy_now");
  if (l.is_auction) out.push("auction");
  if (l.accepts_offers || l.listing_type === "offer") out.push("offer");
  if (l.accepts_trades) out.push("trade");
  return out;
}

/** Department and, where it has one, the category inside it — the two levels sellers filter by. */
export function listingGroup(l: ListingRow): { department: string; departmentLabel: string; sub: string; subLabel: string } {
  const department = listingDepartment(l);
  const departmentLabel = MARKET_DEPARTMENTS.find((d) => d.value === department)?.label ?? department;
  if (department === "collectibles") { const key = categoryKey(l.category); return { department, departmentLabel, sub: key, subLabel: categoryLabel(key) ?? "Other" }; }
  const type = String((l.product_details as Record<string, unknown> | null)?.["type"] ?? "");
  return { department, departmentLabel, sub: type, subLabel: type };
}

export type MySort = "newest" | "oldest" | "price_desc" | "price_asc" | "expiring";
export type MyFilters = { status: MyStatus | "all"; q: string; department: string; sub: string; method: SaleMethod | ""; fulfillment: "" | "shipping" | "pickup" | "both"; sort: MySort };
export const listPrice = (l: ListingRow) => (l.is_auction ? Number(l.current_bid ?? l.starting_bid ?? 0) : Number(l.price ?? l.buy_now_price ?? 0));

export function filterMyListings(items: ListingRow[], f: MyFilters, fulfillmentOf: (id: string) => "shipping" | "pickup" | "both", now = Date.now()): ListingRow[] {
  const text = f.q.trim().toLowerCase();
  const out = items.filter((l) => {
    const s = myStatus(l, now);
    if (s === "removed") return false;
    if (f.status !== "all" && s !== f.status) return false;
    const g = listingGroup(l);
    if (f.department && g.department !== f.department) return false;
    if (f.sub && g.sub !== f.sub) return false;
    if (f.method && !saleMethods(l).includes(f.method)) return false;
    if (f.fulfillment && fulfillmentOf(l.id) !== f.fulfillment) return false;
    if (text && !`${l.title} ${g.departmentLabel} ${g.subLabel} ${l.category ?? ""}`.toLowerCase().includes(text)) return false;
    return true;
  });
  const created = (l: ListingRow) => Date.parse(l.created_at ?? "") || 0;
  const ends = (l: ListingRow) => Date.parse(l.is_auction && l.auction_ends_at ? l.auction_ends_at : l.expires_at) || Infinity;
  return out.sort((a, b) =>
    f.sort === "oldest" ? created(a) - created(b)
    : f.sort === "price_desc" ? listPrice(b) - listPrice(a)
    : f.sort === "price_asc" ? listPrice(a) - listPrice(b)
    : f.sort === "expiring" ? ends(a) - ends(b)
    : created(b) - created(a));
}

export function statusCounts(items: ListingRow[], now = Date.now()): Record<MyStatus | "all", number> {
  const c: Record<MyStatus | "all", number> = { all: 0, active: 0, draft: 0, paused: 0, reserved: 0, sold: 0, expired: 0, removed: 0 };
  for (const l of items) { const s = myStatus(l, now); c[s]++; if (s !== "removed") c.all++; }
  return c;
}

export function timeLeft(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso) - now;
  if (!(ms > 0)) return "Ended";
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m left`;
}
