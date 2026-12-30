import { describe, expect, it } from "vitest";
import { noticeTarget } from "./notificationLinks";

describe("transaction notices open the section that holds the transaction", () => {
  it("sends a seller's offer notice to Offers & Sales and a buyer's to My Offers", () => {
    expect(noticeTarget("offer", "/store")).toEqual({ to: "/store", hash: "offers" });
    expect(noticeTarget("offer", "/orders")).toEqual({ to: "/offers", hash: "offers-sent" });
    expect(noticeTarget("offer", "/vault")).toEqual({ to: "/offers", hash: "offers-received" });
  });
  it("sends a seller's order notice to their orders and leaves exact pages alone", () => {
    expect(noticeTarget("order", "/store")).toEqual({ to: "/store", hash: "orders" });
    expect(noticeTarget("offer", "/market/abc")).toEqual({ to: "/market/abc" });
    expect(noticeTarget("follow", "/seller/tim")).toEqual({ to: "/seller/tim" });
    expect(noticeTarget("offer", null)).toBeNull();
  });
  it("opens the seller's orders from older reminders that pointed at a page that never existed", () => {
    expect(noticeTarget("shipping", "/seller")).toEqual({ to: "/store/manage/orders" });
    expect(noticeTarget("order_cancelled", "/seller")).toEqual({ to: "/store/manage/orders" });
  });
});
