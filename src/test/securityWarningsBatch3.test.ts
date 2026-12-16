import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toPublicTrending } from "@/lib/discovery.functions";

describe("final security warnings", () => {
  it("go-live alerts use server-chosen wording, never the seller-written show title", () => {
    const src = readFileSync("src/lib/push.functions.ts", "utf8");
    const fn = src.slice(src.indexOf("export const notifyGoingLive"), src.indexOf("export const sendTestPush"));
    expect(fn).toContain("const body = LIVE_START_ALERT_BODY;");
    expect(fn).not.toMatch(/stream\.title/);
    expect(fn).not.toMatch(/select\("[^"]*\btitle\b/);
  });
  it("visitors receive the trending order without the private-signal score", () => {
    const out = toPublicTrending([{ id: "a", source: "marketplace", title: "T", imageUrl: null, href: { to: "/market/$id", params: { id: "a" } }, priceCents: 100, score: 42 }]);
    expect(out).toEqual([{ id: "a", source: "marketplace", title: "T", imageUrl: null, href: { to: "/market/$id", params: { id: "a" } }, priceCents: 100 }]);
    expect(out[0]).not.toHaveProperty("score");
  });
});

describe("scheduled alerts use fixed wording", () => {
  it("show reminders and auction-ending alerts never send the seller-written title", () => {
    const reminders = readFileSync("src/routes/api/public/hooks/show-reminders.ts", "utf8");
    const ending = readFileSync("src/routes/api/public/hooks/auction-ending.ts", "utf8");
    expect(reminders).not.toMatch(/const body = show\.title/);
    expect(ending).not.toMatch(/\$\{l\.title\}/);
  });
});
