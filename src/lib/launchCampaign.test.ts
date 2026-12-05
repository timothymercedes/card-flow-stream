import { describe, expect, it } from "vitest";
import { LAUNCH_CAMPAIGN, LAUNCH_COPY, isPublicStoreUrl, launchPageVisible, storeCtas, storeLinksActive, type LaunchCampaign } from "./launchCampaign";

const IOS = "https://apps.apple.com/us/app/pullbid-live/id1234567890";
const AND = "https://play.google.com/store/apps/details?id=com.pullbidlive.app";
const both = (over: Partial<LaunchCampaign> = {}): LaunchCampaign => ({ status: "live", stores: { ios: { url: IOS, approved: true }, android: { url: AND, approved: true } }, ...over });

describe("app launch campaign", () => {
  it("ships as a draft with no store links and both buttons marked Coming soon", () => {
    expect(LAUNCH_CAMPAIGN.status).toBe("draft");
    expect(LAUNCH_CAMPAIGN.stores).toEqual({ ios: { url: null, approved: false }, android: { url: null, approved: false } });
    expect(storeCtas(LAUNCH_CAMPAIGN).map((c) => [c.label, c.note, c.href])).toEqual([["App Store", "Coming soon", null], ["Google Play", "Coming soon", null]]);
  });
  it("turns the download buttons on only when live and BOTH listings are approved with real public links", () => {
    expect(storeLinksActive(both())).toBe(true);
    expect(storeCtas(both()).map((c) => c.href)).toEqual([IOS, AND]);
    expect(storeLinksActive(both({ status: "announced" }))).toBe(false);
    expect(storeLinksActive(both({ stores: { ios: { url: IOS, approved: true }, android: { url: AND, approved: false } } }))).toBe(false);
    expect(storeLinksActive(both({ stores: { ios: { url: IOS, approved: true }, android: { url: null, approved: true } } }))).toBe(false);
    expect(storeCtas(both({ stores: { ios: { url: IOS, approved: true }, android: { url: null, approved: true } } })).every((c) => c.href === null && c.note === "Coming soon")).toBe(true);
  });
  it("accepts only public store listing addresses", () => {
    expect(isPublicStoreUrl("ios", "https://testflight.apple.com/join/abc123")).toBe(false);
    expect(isPublicStoreUrl("ios", "http://apps.apple.com/us/app/x/id1234567890")).toBe(false);
    expect(isPublicStoreUrl("ios", "https://apps.apple.com/app/id1234567890")).toBe(true);
    expect(isPublicStoreUrl("android", "https://play.google.com/apps/testing/com.pullbidlive.app")).toBe(false);
    expect(isPublicStoreUrl("android", "https://example.com/store/apps/details?id=com.pullbidlive.app")).toBe(false);
    expect(isPublicStoreUrl("android", AND)).toBe(true);
  });
  it("keeps a draft campaign out of the public site", () => {
    expect(launchPageVisible("draft", false)).toBe(false);
    expect(launchPageVisible("draft", true)).toBe(true);
    expect(launchPageVisible("announced", false)).toBe(true);
  });
  it("names the three divisions separately", () => {
    expect(LAUNCH_COPY.divisions.map((d) => d.name)).toEqual(["Marketplace", "PB Store", "PB Bazaar"]);
  });
});
