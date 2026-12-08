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
};

const ALL: readonly (CreateOption & { sellerOnly?: true })[] = [
  { key: "post", label: "Create Post", hint: "Share with the Community", to: "/feed", hash: "feed-composer" },
  { key: "reel", label: "Create Reel", hint: "Post a short video", to: "/reels/new" },
  { key: "sell", label: "Sell an Item", hint: "List it on the Marketplace", to: "/my-listings", sellerOnly: true },
  { key: "vault", label: "Add to Vault", hint: "Add to your collection", to: "/vault" },
  { key: "flex", label: "Start Flex Live", hint: "Show off and chat, no selling", to: "/showoff" },
  { key: "auction", label: "Start Live Auction", hint: "Sell live and take bids", to: "/sell", sellerOnly: true },
  { key: "schedule", label: "Schedule a Show", hint: "Plan an upcoming live show", to: "/shows", sellerOnly: true },
  { key: "group", label: "Create Group Chat", hint: "Not available yet", to: null },
];

/** The options this member is allowed to see. Selling, auctions and show scheduling need an approved seller. */
export function createOptions(who: { signedIn: boolean; isSeller: boolean }): CreateOption[] {
  if (!who.signedIn) return [];
  return ALL.filter((o) => !o.sellerOnly || who.isSeller).map(({ sellerOnly: _s, ...o }) => o);
}

const HIDDEN_PREFIXES = ["/checkout", "/bazaar/checkout", "/live/", "/join-cam", "/studio", "/stories", "/auth", "/onboarding", "/reset-password"];
const HIDDEN_EXACT = new Set(["/cart", "/bazaar/cart", "/reels", "/reels/new", "/showoff", "/sell"]);

/** The button stays out of the way during checkout, full-screen content and active streaming. */
export function createHiddenOn(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return HIDDEN_EXACT.has(path) || HIDDEN_PREFIXES.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)));
}
