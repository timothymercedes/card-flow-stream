import { describe, expect, it } from "vitest";
import { createHiddenOn, createOptions } from "./createMenu";

describe("universal Create menu", () => {
  it("offers the eight approved options, in order, to an approved seller", () => {
    expect(createOptions({ signedIn: true, isSeller: true }).map((o) => o.label)).toEqual([
      "Create Post", "Create Reel", "Sell an Item", "Add to Vault", "Start Flex Live", "Start Live Auction", "Schedule a Show", "Create Group Chat",
    ]);
  });
  it("keeps selling, live auctions and show scheduling away from members who are not approved sellers", () => {
    expect(createOptions({ signedIn: true, isSeller: false }).map((o) => o.key)).toEqual(["post", "reel", "vault", "flex", "group"]);
  });
  it("offers nothing to signed-out visitors", () => {
    expect(createOptions({ signedIn: false, isSeller: true })).toEqual([]);
  });
  it("keeps Flex Live and Live Auction as two separate options and never offers a trade", () => {
    const o = createOptions({ signedIn: true, isSeller: true });
    expect(o.find((x) => x.key === "flex")?.to).not.toBe(o.find((x) => x.key === "auction")?.to);
    expect(o.some((x) => /trade/i.test(x.label))).toBe(false);
  });
  it("shows Create Group Chat as unavailable until group chats exist", () => {
    expect(createOptions({ signedIn: true, isSeller: false }).find((o) => o.key === "group")?.to).toBeNull();
    expect(createOptions({ signedIn: true, isSeller: false, groupChats: false }).find((o) => o.key === "group")?.hint).toBe("Not available yet");
  });
  it("opens the new-group form in Messages once group chats are switched on", () => {
    const g = createOptions({ signedIn: true, isSeller: false, groupChats: true }).find((o) => o.key === "group");
    expect(g?.to).toBe("/messages");
    expect(g?.search).toEqual({ tab: "groups", new: "group" });
  });
  it("hides during checkout, full-screen content and live streaming only", () => {
    for (const p of ["/cart", "/checkout/return", "/bazaar/checkout", "/live/abc", "/reels", "/showoff", "/stories"]) expect(createHiddenOn(p)).toBe(true);
    for (const p of ["/", "/live", "/market", "/feed", "/vault", "/messages", "/settings"]) expect(createHiddenOn(p)).toBe(false);
  });
});
