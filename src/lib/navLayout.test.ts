import { describe, expect, it } from "vitest";
import { moreMenuGroups } from "./navConfig";
import { DEFAULT_NAV_LAYOUT, MAX_PINS, bottomTabs, normalizeNavLayout, pinnedItems, setShortcut, togglePin } from "./navLayout";

const who = { signedIn: true, username: "alice" };

describe("member-chosen navigation", () => {
  it("keeps Home first and defaults to Live, Market, Community, Chat", () => {
    expect(bottomTabs(DEFAULT_NAV_LAYOUT, who).map((t) => t.label)).toEqual(["Home", "Live", "Market", "Community", "Chat"]);
  });
  it("lets a member choose Vault, Profile, PB Trade, PB Store or PB Bazaar for the four shortcuts", () => {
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
});
