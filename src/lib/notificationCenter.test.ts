import { describe, expect, it } from "vitest";
import { filterNotices, groupNotices, noticeCategory, noticeClearable, type Notice } from "./notificationCenter";

const base: Notice = { id: "1", type: "like", body: "A liked your post", link: "/feed", read: false, created_at: "2026-12-08T20:00:00Z" };

describe("Notification Center categories", () => {
  it("keeps Marketplace offers and auction activity under Offers", () => {
    expect(noticeCategory({ ...base, type: "outbid" })).toBe("offers");
    expect(noticeCategory({ ...base, type: "auction_ending" })).toBe("offers");
  });
  it("distinguishes orders, trades, Live and account security", () => {
    expect(noticeCategory({ ...base, type: "payment_failed" })).toBe("orders");
    expect(noticeCategory({ ...base, type: "trade_update" })).toBe("trades");
    expect(noticeCategory({ ...base, type: "live_started" })).toBe("live");
    expect(noticeCategory({ ...base, type: "security" })).toBe("account");
  });
  it("recognizes Vault activity even when an older notice uses a generic type", () => {
    expect(noticeCategory({ ...base, type: "listing", body: "Your Vault card received a heart", link: "/vault" })).toBe("vault");
  });
  it("places existing seller-live alerts under Live", () => {
    expect(noticeCategory({ ...base, type: "seller_live", link: "/live/show" })).toBe("live");
  });
  it.each(["order_packed", "order_ready_for_dropoff", "order_shipped", "order_delivered", "order_cancelled"])("keeps %s under Orders and retained", type => {
    const notice = { ...base, type, link: "/orders/order", read: true };
    expect(noticeCategory(notice)).toBe("orders");
    expect(noticeClearable(notice)).toBe(false);
  });
  it("Unread filters only unread notices and a category does not hide other activity", () => {
    const items = [base, { ...base, id: "2", type: "order", read: true }];
    expect(filterNotices(items, "unread").map((n) => n.id)).toEqual(["1"]);
    expect(filterNotices(items, "orders").map((n) => n.id)).toEqual(["2"]);
    expect(filterNotices(items, "all")).toHaveLength(2);
  });
});

describe("Notification Center clearing and grouping", () => {
  it("allows clearing a read social notice but not an unread one", () => {
    expect(noticeClearable({ ...base, read: true })).toBe(true);
    expect(noticeClearable(base)).toBe(false);
  });
  it("never offers clearing for essential payment, security or prize notices", () => {
    expect(noticeClearable({ ...base, type: "payment_failed", read: true })).toBe(false);
    expect(noticeClearable({ ...base, type: "security", read: true })).toBe(false);
    expect(noticeClearable({ ...base, type: "giveaway_win", read: true })).toBe(false);
  });
  it("groups repeated likes to the same target on the same day", () => {
    const groups = groupNotices([base, { ...base, id: "2", body: "B liked your post", read: true }]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.entries.map((n) => n.id)).toEqual(["1", "2"]);
    expect(groups[0]?.unreadIds).toEqual(["1"]);
  });
  it("does not merge different targets, days or transaction notices", () => {
    const groups = groupNotices([
      base,
      { ...base, id: "2", link: "/feed?post=other" },
      { ...base, id: "3", created_at: "2026-12-07T20:00:00Z" },
      { ...base, id: "4", type: "order" },
    ]);
    expect(groups).toHaveLength(4);
  });
});
