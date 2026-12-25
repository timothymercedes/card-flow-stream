import { describe, expect, it } from "vitest";
import { offerReminderDue, offerReminderLink } from "./acceptedOfferRelease";
import { noticeTarget } from "./notificationLinks";

const MIN = 60_000, accepted = Date.parse("2026-12-09T12:00:00Z");

describe("accepted-offer payment reminder", () => {
  it("is due only inside the last five minutes of the 3-hour payment window", () => {
    expect(offerReminderDue(accepted, accepted + 174 * MIN)).toBe(false);
    expect(offerReminderDue(accepted, accepted + 175 * MIN)).toBe(true);
    expect(offerReminderDue(accepted, accepted + 179 * MIN)).toBe(true);
    expect(offerReminderDue(accepted, accepted + 180 * MIN)).toBe(false);
    expect(offerReminderDue(Number.NaN, accepted)).toBe(false);
  });
  it("opens the buyer's exact offer", () => {
    expect(noticeTarget("offer", offerReminderLink("abc"))).toEqual({ to: "/offers", hash: "my-offer-abc" });
  });
});

describe("offer notices", () => {
  it("open the offer on its listing rather than the top of the page", () => {
    expect(noticeTarget("offer", "/market/4967bd89-5612-4cd1-bc1d-6e9aed6935df")).toEqual({ to: "/market/4967bd89-5612-4cd1-bc1d-6e9aed6935df", hash: "offer" });
  });
  it("leave other listing notices alone", () => {
    expect(noticeTarget("bid", "/market/4967bd89-5612-4cd1-bc1d-6e9aed6935df")).toEqual({ to: "/market/4967bd89-5612-4cd1-bc1d-6e9aed6935df" });
  });
});
