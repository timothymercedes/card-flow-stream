import { describe, expect, it } from "vitest";
import { moreMenuGroups } from "./navConfig";
import { DEFAULT_NAV_LAYOUT, MAX_DESKTOP_LINKS, MAX_PINS, bottomTabs, moveInList, normalizeNavLayout, orderGroups, pinnedItems, setDesktopLink, setShortcut, togglePin } from "./navLayout";

const who = { signedIn: true, username: "alice" };

describe("member-chosen navigation", () => {
  it("keeps Home first and defaults to Live, Market, Community, Chat", () => {
    expect(bottomTabs(DEFAULT_NAV_LAYOUT, who).map((t) => t.label)).toEqual(["Home", "Live", "Market", "Community", "Chat"]);
  });
  it("lets a member choose Vault, Profile, PB Trade, PB Hub or PB Bazaar for the four shortcuts", () => {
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
    expect(DEFAULT_NAV_LAYOUT.desktop).toEqual(["live", "market", "store", "bazaar", "community", "chat"]);
    const hidden = setDesktopLink(DEFAULT_NAV_LAYOUT, "bazaar", false).layout;
    expect(hidden.desktop).toEqual(["live", "market", "store", "community", "chat"]);
    expect(setDesktopLink(hidden, "vault", true).layout.desktop).toEqual(["live", "market", "store", "community", "chat", "vault"]);
    expect(moveInList(hidden.desktop, "community", -1)).toEqual(["live", "market", "community", "store", "chat"]);
    expect(moveInList(hidden.desktop, "live", -1)).toEqual(hidden.desktop);
  });
  it("never lets the desktop bar grow past its limit, and keeps an emptied bar empty", () => {
    // The default bar (Live, Market, PB Hub, PB Bazaar, Community, Chat) is already full: a seventh link is refused until one is hidden.
    let l = DEFAULT_NAV_LAYOUT;
    expect(l.desktop).toHaveLength(MAX_DESKTOP_LINKS);
    expect(setDesktopLink(l, "vault", true).full).toBe(true);
    l = setDesktopLink(setDesktopLink(l, "bazaar", false).layout, "vault", true).layout;
    expect(l.desktop).toEqual(["live", "market", "store", "community", "chat", "vault"]);
    expect(setDesktopLink(l, "bazaar", true).full).toBe(true);
    expect(normalizeNavLayout({ desktop: [] }).desktop).toEqual([]);
    expect(normalizeNavLayout({ desktop: ["admin", "live", "live"] }).desktop).toEqual(["live"]);
  });
  it("reorders More groups without ever dropping one", () => {
    const l = normalizeNavLayout({ groups: ["shopping", "nonsense", "account"] });
    expect(l.groups).toEqual(["shopping", "account", "personal", "collect", "selling", "community"]);
    const titles = orderGroups(moreMenuGroups({ ...who, isSeller: false }), l.groups).map((g) => g.title);
    expect(titles).toEqual(["Shopping", "Account & Support", "Personal Access", "Collect & Trade", "Selling & Activity", "Community"]);
  });
});
