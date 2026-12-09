import { describe, expect, it } from "vitest";
import { DEFAULT_TREND_WEIGHTS as D, parseTrendWeights, rankTrending, trendEligible, trendScore, type TrendCandidate, type TrendSignal } from "./trending";

// The weighting rules below are shown with one person; the people rule has its own tests.
const W = { ...D, minPeople: 1 };
const now = Date.parse("2026-12-08T12:00:00Z");
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
const sig = (kind: TrendSignal["kind"], actorId: string | null, h = 1): TrendSignal => ({ kind, actorId, at: ago(h) });
const item = (over: Partial<TrendCandidate>): TrendCandidate => ({ id: "x", source: "marketplace", title: "Item", imageUrl: null, ownerId: "owner", href: { to: "/market/$id", params: { id: "x" } }, priceCents: 1000, available: true, visibility: "public", signals: [], ...over });

describe("platform-wide trending", () => {
  it("repeated actions by one person count once", () => {
    const once = trendScore(item({ signals: [sig("heart", "a")] }), W, now);
    const spam = trendScore(item({ signals: Array.from({ length: 50 }, (_, i) => sig("heart", "a", 1 + i / 100)) }), W, now);
    expect(spam).toBe(once);
  });
  it("an owner's own views, hearts and bids never count", () => {
    expect(trendScore(item({ signals: [sig("view", "owner"), sig("heart", "owner"), sig("bid", "owner")] }), W, now)).toBe(0);
  });
  it("activity with no known person is ignored", () => {
    expect(trendScore(item({ signals: [sig("view", null), sig("view", null)] }), W, now)).toBe(0);
  });
  it("purchases outweigh offers and bids, which outweigh hearts, which outweigh views", () => {
    const s = (k: TrendSignal["kind"]) => trendScore(item({ signals: [sig(k, "a")] }), W, now);
    expect(s("purchase")).toBeGreaterThan(s("offer"));
    expect(s("offer")).toBe(s("bid"));
    expect(s("bid")).toBeGreaterThan(s("heart"));
    expect(s("heart")).toBeGreaterThan(s("view"));
  });
  it("newer engagement counts more and activity outside the window counts nothing", () => {
    expect(trendScore(item({ signals: [sig("bid", "a", 1)] }), W, now)).toBeGreaterThan(trendScore(item({ signals: [sig("bid", "a", 100)] }), W, now));
    expect(trendScore(item({ signals: [sig("bid", "a", 200)] }), W, now)).toBe(0);
  });
  it("private, followers-only, unavailable items and Vault items not accepting offers are never trending", () => {
    const hot = [sig("purchase", "a"), sig("bid", "b"), sig("heart", "c")];
    expect(trendEligible(item({ visibility: "private", signals: hot }))).toBe(false);
    expect(trendEligible(item({ visibility: "followers", signals: hot }))).toBe(false);
    expect(trendEligible(item({ available: false, signals: hot }))).toBe(false);
    expect(trendEligible(item({ source: "vault", acceptsOffers: false, signals: hot }))).toBe(false);
    expect(trendEligible(item({ source: "vault", acceptsOffers: true, signals: hot }))).toBe(true);
    expect(rankTrending([item({ id: "p", visibility: "private", signals: hot }), item({ id: "v", source: "vault", acceptsOffers: false, signals: hot })], W, now)).toEqual([]);
  });
  it("ranks every division together and never fills the list with items nobody engaged with", () => {
    const list = rankTrending([
      item({ id: "m", source: "marketplace", signals: [sig("bid", "a"), sig("bid", "b")] }),
      item({ id: "b", source: "bazaar", href: { to: "/bazaar/products/$id", params: { id: "b" } }, signals: [sig("purchase", "a"), sig("purchase", "b")] }),
      item({ id: "s", source: "pb_store", signals: [sig("heart", "a")] }),
      item({ id: "quiet", source: "marketplace" }),
    ], W, now);
    expect(list.map((x) => x.id)).toEqual(["b", "m", "s"]);
    expect(list[0]!.href).toEqual({ to: "/bazaar/products/$id", params: { id: "b" } });
  });
  it("weights come from a setting and bad values fall back to the defaults", () => {
    expect(parseTrendWeights('{"heart": 7, "purchase": -4, "view": "abc"}')).toMatchObject({ heart: 7, purchase: W.purchase, view: W.view });
    expect(parseTrendWeights("not json")).toEqual(D);
    expect(parseTrendWeights(null)).toEqual(D);
  });
  it("one account alone never makes an item trend; two different people do", () => {
    expect(D.minPeople).toBe(2);
    const alone = item({ signals: [sig("heart", "a"), sig("offer", "a"), sig("bid", "a"), sig("purchase", "a")] });
    expect(trendScore(alone, D, now)).toBe(0);
    expect(rankTrending([alone], D, now)).toEqual([]);
    expect(trendScore(item({ signals: [sig("heart", "a"), sig("heart", "b")] }), D, now)).toBeGreaterThan(0);
  });
  it("the owner and their own repeats do not count towards the two people", () => {
    expect(trendScore(item({ signals: [sig("bid", "owner"), sig("bid", "a"), sig("heart", "a")] }), D, now)).toBe(0);
  });
  it("suspended accounts count nothing, alone or towards the two people", () => {
    const c = item({ signals: [sig("purchase", "bad"), sig("heart", "a"), sig("heart", "b")] });
    const clean = item({ signals: [sig("heart", "a"), sig("heart", "b")] });
    expect(trendScore(c, D, now, new Set(["bad"]))).toBe(trendScore(clean, D, now));
    expect(trendScore(item({ signals: [sig("purchase", "bad"), sig("heart", "a")] }), D, now, new Set(["bad"]))).toBe(0);
    expect(rankTrending([c], D, now, 10, new Set(["bad", "a"]))).toEqual([]);
  });
  it("the people rule is a setting, and a bad value falls back to two", () => {
    expect(parseTrendWeights('{"minPeople":3}').minPeople).toBe(3);
    expect(parseTrendWeights('{"minPeople":0}').minPeople).toBe(2);
  });
});
