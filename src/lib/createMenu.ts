// Universal Create menu (Phase 2, requirement 10): the eight approved options, each opening the
// creation flow that already exists. The destination pages still check who may use them.
export type CreateKey = "post" | "reel" | "sell" | "vault" | "flex" | "auction" | "schedule" | "group";
export type CreateOption = {
  key: CreateKey;
  label: string;
  hint: string;
  /** Null while the feature behind it is not switched on; shown disabled, never as a working button. */
  to: string | null;
  hash?: string;
  search?: Record<string, string>;
  params?: Record<string, string>;
};

const ALL: readonly (CreateOption & { sellerOnly?: true })[] = [
  { key: "post", label: "Create Post", hint: "Share with the Community", to: "/feed", hash: "feed-composer" },
  { key: "reel", label: "Create Reel", hint: "Post a short video", to: "/reels/new" },
  { key: "sell", label: "Sell an Item", hint: "List it on the Marketplace", to: "/sell", search: { create: "listing" }, sellerOnly: true },
  { key: "vault", label: "Add to Vault", hint: "Add to your collection", to: "/vault", search: { new: "item" } },
  { key: "flex", label: "Start Flex Live", hint: "Show off and chat, no selling", to: "/showoff" },
  { key: "auction", label: "Start Live Auction", hint: "Sell live and take bids", to: "/sell", sellerOnly: true },
  { key: "schedule", label: "Schedule a Show", hint: "Plan an upcoming live show", to: "/shows/$id/edit", params: { id: "new" }, sellerOnly: true },
  { key: "group", label: "Create Group Chat", hint: "Private chat with several members", to: "/messages", search: { tab: "groups", new: "group" } },
];

/** The options this member is allowed to see. Selling, auctions and show scheduling need an approved seller. */
/** Group chats are offered as a working option only once they are switched on; until then the option is shown disabled. */
export function createOptions(who: { signedIn: boolean; isSeller: boolean; groupChats?: boolean }): CreateOption[] {
  if (!who.signedIn) return [];
  return ALL.filter((o) => !o.sellerOnly || who.isSeller).map(({ sellerOnly: _s, ...o }) =>
    o.key === "group" && !who.groupChats ? { key: o.key, label: o.label, hint: "Not available yet", to: null } : o);
}

/** Optional one-time intent: ordinary Sell links keep the existing live default. */
export function sellCreateSearch(search: Record<string, unknown>): { create?: "listing" } {
  return search["create"] === "listing" ? { create: "listing" } : {};
}

const HIDDEN_PREFIXES = ["/checkout", "/bazaar/checkout", "/live/", "/join-cam", "/studio", "/stories", "/auth", "/onboarding", "/reset-password"];
const HIDDEN_EXACT = new Set(["/cart", "/bazaar/cart", "/reels", "/reels/new", "/showoff", "/sell"]);

/** The button stays out of the way during checkout, full-screen content and active streaming. */
export function createHiddenOn(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return HIDDEN_EXACT.has(path) || HIDDEN_PREFIXES.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)));
}
