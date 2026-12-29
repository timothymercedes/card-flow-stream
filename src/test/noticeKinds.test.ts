import { describe, expect, it } from "vitest";
import { ACCEPTED_NOTICE_KINDS, acceptedNoticeKind } from "@/lib/noticeKinds";

describe("bell notices are saved with a kind the database accepts", () => {
  it("keeps an accepted kind", () => {
    for (const k of ["offer", "shipping", "order_cancelled", "system"]) expect(acceptedNoticeKind(k)).toBe(k);
  });
  it("saves bid, outbid, live and show-reminder notices instead of losing them", () => {
    for (const k of ["bid", "outbid", "collab_response", "share_live", "live_started", "show_reminder_24h", "show_reminder_1h", "shipment_overdue"]) {
      expect(ACCEPTED_NOTICE_KINDS as readonly string[]).toContain(acceptedNoticeKind(k));
    }
    expect(acceptedNoticeKind("outbid")).toBe("offer");
    expect(acceptedNoticeKind("show_reminder_1h")).toBe("seller_live");
    expect(acceptedNoticeKind("something_new")).toBe("system");
  });
});
