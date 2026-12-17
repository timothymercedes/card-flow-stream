import { describe, expect, it } from "vitest";
import { moreMenuGroups } from "./navConfig";
import { DEFAULT_NAV_LAYOUT, MAX_DESKTOP_LINKS, MAX_PINS, bottomTabs, moveInList, normalizeNavLayout, orderGroups, pinnedItems, setDesktopLink, setShortcut, togglePin } from "./navLayout";

const who = { signedIn: true, username: "alice" };

describe("member-chosen navigation", () => {
  it("keeps Home first and defaults to Live, Market, Community, Chat", () => {
    expect(bottomTabs(DEFAULT_NAV_LAYOUT, who).map((t) => t.label)).toEqual(["Home", "Live", "Market", "Community", "Chat"]);
  });
  it("lets a member choose Vault, Profile, PB Trade, PB Store, PB Hub or PB Bazaar for the four shortcuts", () => {
    const l = normalizeNavLayout({ shortcuts: ["vault", "profile", "trade", "bazaar"] });
    expect(bottomTabs(l, who).map((t) => t.to)).toEqual(["/", "/vault", "/@alice", "/trades", "/bazaar"]);
  });
  it("always has exactly four different shortcuts, whatever was saved", () => {
    expect(normalizeNavLayout({ shortcuts: ["vault", "vault", "home", "more", "nonsense"] }).shortcuts).toEqual(["vault", "live", "market", "community"]);
    expect(normalizeNavLayout({ shortcuts: ["live", "market", "community", "chat", "vault", "store"] }).shortcuts).toHaveLength(4);
    expect(normalizeNavLayout(null)).toEqual(DEFAULT_NAV_LAYOUT);
  });
  it("swaps two shortcuts instead of showing one twice", () => {
    expect(setShortcut(DEFAULT_NAV_LAYOUT, 0, "chat").shortcuts).toEqual(["chat", "market", "community", "live"]);
    expect(setShortcut(DEFAULT_NAV_LAYOUT, 3, "vault").shortcuts).toEqual(["live", "market", "community", "vault"]);
    expect(setShortcut(DEFAULT_NAV_LAYOUT, 9, "vault")).toBe(DEFAULT_NAV_LAYOUT);
  });
  it("pins and unpins, and refuses more than the limit", () => {
    let l = DEFAULT_NAV_LAYOUT;
    for (let i = 0; i < MAX_PINS; i++) l = togglePin(l, `k${i}`).layout;
    expect(l.pins).toHaveLength(MAX_PINS);
    expect(togglePin(l, "one-more")).toEqual({ layout: l, full: true });
    expect(togglePin(l, "k0").layout.pins).not.toContain("k0");
  });
  it("shows only pins the member can still open", () => {
    const l = normalizeNavLayout({ pins: ["vault", "seller-hub", "gone"] });
    expect(pinnedItems(l, moreMenuGroups({ ...who, isSeller: false })).map((i) => i.label)).toEqual(["My Vault"]);
    expect(pinnedItems(l, moreMenuGroups({ ...who, isSeller: true })).map((i) => i.label)).toEqual(["My Vault", "Seller Hub"]);
  });
  it("keeps the current desktop links by default and lets a member hide, show and reorder them", () => {
    expect(DEFAULT_NAV_LAYOUT.desktop).toEqual(["live", "market", "pbstore", "store", "bazaar", "community", "vault", "chat"]);
    const hidden = setDesktopLink(DEFAULT_NAV_LAYOUT, "bazaar", false).layout;
    expect(hidden.desktop).toEqual(["live", "market", "pbstore", "store", "community", "vault", "chat"]);
    expect(setDesktopLink(hidden, "bazaar", true).layout.desktop).toEqual(["live", "market", "pbstore", "store", "community", "vault", "chat", "bazaar"]);
    expect(moveInList(hidden.desktop, "community", -1)).toEqual(["live", "market", "pbstore", "community", "store", "vault", "chat"]);
    expect(moveInList(hidden.desktop, "live", -1)).toEqual(hidden.desktop);
  });
  it("never lets the desktop bar grow past its limit, and keeps an emptied bar empty", () => {
    // The default bar (Live, Market, PB Store, PB Hub, PB Bazaar, Community, Vault, Chat) holds every link and is full.
    const l = DEFAULT_NAV_LAYOUT;
    expect(l.desktop).toHaveLength(MAX_DESKTOP_LINKS);
    expect(normalizeNavLayout({ desktop: [...l.desktop, "live", "vault"] }).desktop).toHaveLength(MAX_DESKTOP_LINKS);
    expect(normalizeNavLayout({ desktop: [] }).desktop).toEqual([]);
    expect(normalizeNavLayout({ desktop: ["admin", "live", "live"] }).desktop).toEqual(["live"]);
  });
  it("PB Hub and PB Store are separate tabs: PB Hub keeps its saved key and opens its Coming Soon page, PB Store opens the store", () => {
    const tabs = bottomTabs(normalizeNavLayout({ shortcuts: ["store", "pbstore", "live", "market"] }), { ...who, pbStoreOpen: true });
    expect(tabs.slice(1, 3)).toEqual([{ key: "store", label: "PB Hub", to: "/pb-hub" }, { key: "pbstore", label: "PB Store", to: "/shop" }]);
    const closed = bottomTabs(normalizeNavLayout({ shortcuts: ["pbstore", "live", "market", "community"] }), who).map((t) => t.label);
    expect(closed).toEqual(["Home", "Live", "Market", "Community", "Chat"]);
    expect(bottomTabs(normalizeNavLayout({ shortcuts: ["pbstore", "live", "market", "community"] }), { ...who, pbStoreOpen: true })[1]!.label).toBe("PB Store");
    const shopping = (open: boolean) => moreMenuGroups({ ...who, isSeller: false, pbStoreOpen: open }).find((g) => g.key === "shopping")!.items.map((i) => i.label);
    expect(shopping(false).slice(0, 2)).toEqual(["PB Hub", "PB Bazaar"]);
    expect(shopping(true).slice(0, 3)).toEqual(["PB Store", "PB Hub", "PB Bazaar"]);
  });
  it("reorders More groups without ever dropping one", () => {
    const l = normalizeNavLayout({ groups: ["shopping", "nonsense", "account"] });
    expect(l.groups).toEqual(["shopping", "account", "personal", "collect", "selling", "community"]);
    const titles = orderGroups(moreMenuGroups({ ...who, isSeller: false }), l.groups).map((g) => g.title);
    expect(titles).toEqual(["Shopping", "Account & Support", "Personal Access", "Collect & Trade", "Selling & Activity", "Community"]);
  });
});
