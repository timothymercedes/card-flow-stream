import { describe, expect, it } from "vitest";
import { BOTTOM_TABS, moreMenuGroups, myProfilePath } from "./navConfig";

const member = { signedIn: true, username: "alice", isSeller: false };
const labels = (g: ReturnType<typeof moreMenuGroups>, key: string) => g.find((x) => x.key === key)?.items.map((i) => i.label) ?? [];

describe("phone navigation", () => {
  it("shows Home, Live, Market, Community, Chat by default (More follows as the menu button)", () => {
    expect(BOTTOM_TABS.map((t) => t.label)).toEqual(["Home", "Live", "Market", "Community", "Chat"]);
  });
  it("keeps Vault and Profile out of the bottom bar and inside the More menu", () => {
    expect(BOTTOM_TABS.some((t) => t.to === "/vault" || t.key === "profile")).toBe(false);
    const groups = moreMenuGroups(member);
    expect(labels(groups, "personal")).toContain("My Profile");
    expect(labels(groups, "collect")).toContain("My Vault");
  });
  it("opens the member's own profile, never a fixed name", () => {
    expect(myProfilePath(true, "alice")).toBe("/@alice");
    expect(myProfilePath(true, " ")).toBe("/profile");
    expect(myProfilePath(false, "alice")).toBe("/auth");
  });
  it("groups the More menu as approved", () => {
    const groups = moreMenuGroups(member);
    expect(groups.map((g) => g.title)).toEqual(["Personal Access", "Collect & Trade", "Shopping", "Selling & Activity", "Community", "Account & Support"]);
    expect(labels(groups, "collect").slice(0, 2)).toEqual(["My Vault", "PB Trade"]);
    expect(labels(groups, "shopping")).toEqual(["PB Hub", "PB Bazaar", "Cart", "Orders", "Local Pickup", "Saved Center"]);
    expect(labels(groups, "account")).toEqual(["Settings & Privacy", "Appearance & Layout", "Buyer & Seller Protection", "Help & Support"]);
    expect(labels(groups, "selling")).toEqual(expect.arrayContaining(["Bids & Offers", "Rewards & Achievements"]));
    expect(labels(groups, "community")).toEqual(expect.arrayContaining(["Community", "Reels"]));
  });
  it("shows Seller Hub only to approved sellers", () => {
    expect(labels(moreMenuGroups(member), "selling")).not.toContain("Seller Hub");
    expect(labels(moreMenuGroups({ ...member, isSeller: true }), "selling")).toContain("Seller Hub");
  });
  it("opens My Store on the member's canonical storefront", () => {
    const store = moreMenuGroups({ ...member, isSeller: true }).flatMap(g => g.items).find(i => i.key === 'my-store');
    expect(store?.to).toBe('/seller/alice');
  });
  it("opens each destination's own page, with no two entries sharing one", () => {
    const tos = moreMenuGroups({ ...member, isSeller: true }).flatMap((g) => g.items.map((i) => i.to));
    expect(new Set(tos).size).toBe(tos.length);
    expect(tos).toEqual(expect.arrayContaining(["/offers", "/protection", "/appearance"]));
  });
  it("never lists staff or Owner tools", () => {
    const all = moreMenuGroups({ ...member, isSeller: true }).flatMap((g) => g.items.map((i) => i.to));
    expect(all.some((to) => to.startsWith("/admin"))).toBe(false);
  });
});
