// Phone bottom navigation and the grouped More menu (Phase 2, requirement 2). Destinations are
// existing pages only; nothing here grants access — each page still checks who may open it.
export type NavKey = string;
export type NavItem = { key: NavKey; label: string; to: string };
export type NavGroup = { key: string; title: string; items: NavItem[] };

/** Default phone bottom navigation, in order. "More" follows as a button that opens the More menu. */
export const BOTTOM_TABS: readonly NavItem[] = [
  { key: "home", label: "Home", to: "/" },
  { key: "live", label: "Live", to: "/live" },
  { key: "market", label: "Market", to: "/market" },
  { key: "community", label: "Community", to: "/feed" },
  { key: "chat", label: "Chat", to: "/messages" },
];

/** Where "My Profile" goes: the signed-in member's own profile, their account page until they have a profile name, or sign-in. */
export function myProfilePath(signedIn: boolean, username: string | null | undefined): string {
  if (!signedIn) return "/auth";
  const name = username?.trim();
  return name ? `/@${name}` : "/profile";
}

/**
 * The More menu, grouped. Seller Hub and seller tools appear only for approved sellers. Entries whose
 * pages are not built yet are added with those requirements, never as dead links.
 */
export function moreMenuGroups(who: { signedIn: boolean; username: string | null | undefined; isSeller: boolean; /** PB Store is listed only once the Owner has opened it. */ pbStoreOpen?: boolean }): NavGroup[] {
  const seller = who.isSeller;
  return [
    { key: "personal", title: "Personal Access", items: [
      { key: "profile", label: "My Profile", to: myProfilePath(who.signedIn, who.username) },
      { key: "pinned", label: "Pinned Favorites", to: "/pinned" },
    ] },
    { key: "collect", title: "Collect & Trade", items: [
      { key: "vault", label: "My Vault", to: "/vault" },
      { key: "trade", label: "PB Trade", to: "/trades" },
      { key: "collection", label: "Collection Books", to: "/collection" },
      { key: "wishlist", label: "Wishlist", to: "/wishlist" },
    ] },
    { key: "shopping", title: "Shopping", items: [
      ...(who.pbStoreOpen ? [{ key: "pbstore", label: "PB Store", to: "/shop" }] : []),
      { key: "store", label: "PB Hub", to: "/pb-hub" },
      { key: "bazaar", label: "PB Bazaar", to: "/bazaar" },
      { key: "cart", label: "Cart", to: "/cart" },
      { key: "orders", label: "Orders", to: "/orders" },
      { key: "pickup", label: "Local Pickup", to: "/pickup" },
      { key: "saved", label: "Saved Center", to: "/favorites" },
    ] },
    { key: "selling", title: "Selling & Activity", items: [
      ...(seller ? [
        { key: "seller-hub", label: "Seller Hub", to: "/store" },
        { key: "my-store", label: "My Store", to: who.username?.trim() ? `/seller/${who.username.trim()}` : "/store" },
        { key: "future-shows", label: "My Future Shows", to: "/shows" },
        { key: "live-tools", label: "Live Tools", to: "/obs-hub" },
        { key: "analytics", label: "Analytics", to: "/seller/shipping-analytics" },
        { key: "wallet", label: "Sales & Wallet", to: "/payouts" },
      ] : []),
      { key: "activity", label: "Your Activity", to: "/activity" },
      { key: "offers", label: "Bids & Offers", to: "/offers" },
      { key: "rewards", label: "Rewards & Achievements", to: "/rewards" },
      { key: "quests", label: "Quests & Referrals", to: "/quests" },
    ] },
    { key: "community", title: "Community", items: [
      { key: "feed", label: "Community", to: "/feed" },
      { key: "reels", label: "Reels", to: "/reels" },
      { key: "communities", label: "Communities", to: "/communities" },
      { key: "flex", label: "Flex Live", to: "/showoff" },
    ] },
    { key: "account", title: "Account & Support", items: [
      { key: "settings", label: "Settings & Privacy", to: "/settings" },
      { key: "appearance", label: "Appearance & Layout", to: "/appearance" },
      { key: "protection", label: "Buyer & Seller Protection", to: "/protection" },
      { key: "support", label: "Help & Support", to: "/support" },
    ] },
  ];
}
