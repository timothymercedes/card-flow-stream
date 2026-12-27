import { describe, expect, it } from "vitest";
import { LOGIN_ALERT_LINK, LOGIN_ALERT_TYPE, SIGNAL_INTERVAL_MS, browserFamily, deviceCookieDomain, loginAlertBody, signInVerdict, signalRecentlySent } from "./loginAlert";

const facts = { hasHistory: true, deviceKnown: false, browserKnownOnNetwork: false, newCountry: false };
describe("unfamiliar login alerts", () => {
  it("alerts when an account with earlier sign-ins uses a browser and network it never used", () => {
    expect(signInVerdict(facts)).toBe("unfamiliar");
  });
  it("does not alert for a known device, however long ago it was first seen, or for the very first sign-in", () => {
    expect(signInVerdict({ ...facts, deviceKnown: true })).toBe("known");
    expect(signInVerdict({ ...facts, hasHistory: false })).toBe("first");
  });
  it("recognises the same kind of browser on a network the account already used, without an alert", () => {
    expect(signInVerdict({ ...facts, browserKnownOnNetwork: true })).toBe("recognised");
  });
  it("always alerts for a new country, even from a browser that looks familiar", () => {
    expect(signInVerdict({ ...facts, browserKnownOnNetwork: true, newCountry: true })).toBe("unfamiliar");
  });
  it("a known device stays known in a new country (travel with your own phone is not a new device)", () => {
    expect(signInVerdict({ ...facts, deviceKnown: true, newCountry: true })).toBe("known");
  });
  it("names the country only when it is new, and fits the 500-character notice limit", () => {
    expect(loginAlertBody(true, "BR")).toContain("new country (BR)");
    expect(loginAlertBody(false, "US")).not.toContain("US");
    expect(loginAlertBody(true, null)).not.toContain("country");
    expect(loginAlertBody(true, "BR").length).toBeLessThanOrEqual(500);
  });
  it("uses a notice type the database accepts and an in-app link", () => {
    expect(LOGIN_ALERT_TYPE).not.toBe("security");
    expect(LOGIN_ALERT_LINK.startsWith("/")).toBe(true);
  });
});

describe("the kind of browser", () => {
  const chrome = (v: string) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v} Safari/537.36`;
  it("is the same after a browser update", () => {
    expect(browserFamily(chrome("131.0.0.0"))).toBe("chrome.windows.desktop");
    expect(browserFamily(chrome("132.0.6834.83"))).toBe(browserFamily(chrome("131.0.0.0")));
  });
  it("tells browsers, systems and phone, tablet and desktop apart", () => {
    expect(browserFamily("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("safari.ios.phone");
    expect(browserFamily("Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("safari.ios.tablet");
    expect(browserFamily("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")).toBe("chrome.android.phone");
    expect(browserFamily("Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe("chrome.android.tablet");
    expect(browserFamily("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36")).toBe("app.android.phone");
    expect(browserFamily("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")).toBe("app.ios.phone");
    expect(browserFamily("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("firefox.macos.desktop");
    expect(browserFamily(chrome("131.0.0.0") + " Edg/131.0.0.0")).toBe("edge.windows.desktop");
  });
  it("is unknown when nothing is reported, so nothing is matched on a guess", () => {
    expect(browserFamily(null)).toBeNull(); expect(browserFamily("  ")).toBeNull(); expect(browserFamily("curl/8.0")).toBeNull();
  });
});

describe("one report per browser", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  it("a refresh, another tab or reopening the app within the interval does not report again", () => {
    expect(signalRecentlySent(String(now - 60_000), now)).toBe(true);
    expect(signalRecentlySent(String(now - SIGNAL_INTERVAL_MS + 1), now)).toBe(true);
  });
  it("reports again after the interval, and when the stored time is missing, unreadable or in the future", () => {
    expect(signalRecentlySent(String(now - SIGNAL_INTERVAL_MS), now)).toBe(false);
    for (const v of [null, undefined, "", "abc", "0", String(now + 5_000)]) expect(signalRecentlySent(v, now)).toBe(false);
  });
  it("shares the device ID between pullbidlive.com and www.pullbidlive.com only", () => {
    expect(deviceCookieDomain("pullbidlive.com")).toBe("pullbidlive.com");
    expect(deviceCookieDomain("www.pullbidlive.com")).toBe("pullbidlive.com");
    expect(deviceCookieDomain("card-flow-stream.lovable.app")).toBeNull();
    expect(deviceCookieDomain("evilpullbidlive.com")).toBeNull();
    expect(deviceCookieDomain("localhost")).toBeNull();
  });
  it("treats a device the member removed as unfamiliar again, whatever else matches", () => {
    const familiar = { hasHistory: true, deviceKnown: true, browserKnownOnNetwork: true, newCountry: false };
    expect(signInVerdict({ ...familiar, deviceForgotten: true })).toBe("unfamiliar");
    expect(signInVerdict({ ...familiar, deviceForgotten: false })).toBe("known");
    expect(signInVerdict({ ...familiar, hasHistory: false, deviceForgotten: true })).toBe("first");
  });
});
