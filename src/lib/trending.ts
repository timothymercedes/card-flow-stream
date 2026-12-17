/**
 * Platform-wide Trending (pure, client-safe).
 * Ranks products from every division by genuine engagement. One person counts once per kind of action,
 * an owner's own activity never counts, and newer activity counts more. Weights are settings, not code.
 * Nothing private or unavailable is ever eligible, whatever its score.
 */
export type TrendSource = "marketplace" | "pb_store" | "bazaar" | "live" | "vault";
export type TrendKind = "view" | "heart" | "offer" | "bid" | "purchase";
export type TrendWeights = { view: number; heart: number; offer: number; bid: number; purchase: number; growthBoost: number; halfLifeHours: number; windowHours: number; minPeople: number };
export const DEFAULT_TREND_WEIGHTS: TrendWeights = { view: 1, heart: 3, offer: 5, bid: 5, purchase: 10, growthBoost: 0.5, halfLifeHours: 48, windowHours: 168, minPeople: 2 };

/** Reads the server setting (JSON). Anything missing, negative or absurd falls back to the default. */
export function parseTrendWeights(setting: string | null | undefined): TrendWeights {
  let raw: Record<string, unknown> = {};
  try { const v = setting ? JSON.parse(setting) : {}; if (v && typeof v === "object" && !Array.isArray(v)) raw = v as Record<string, unknown>; } catch { /* default */ }
  const pick = (k: keyof TrendWeights, min: number, max: number) => { const n = Number(raw[k]); return Number.isFinite(n) && n >= min && n <= max ? n : DEFAULT_TREND_WEIGHTS[k]; };
  return { view: pick("view", 0, 100), heart: pick("heart", 0, 100), offer: pick("offer", 0, 100), bid: pick("bid", 0, 100), purchase: pick("purchase", 0, 100),
    growthBoost: pick("growthBoost", 0, 5), halfLifeHours: pick("halfLifeHours", 1, 720), windowHours: pick("windowHours", 1, 720), minPeople: Math.round(pick("minPeople", 1, 20)) };
}

export type TrendSignal = { kind: TrendKind; actorId: string | null; at: string };
export type TrendCandidate = {
  id: string; source: TrendSource; title: string; imageUrl: string | null; ownerId: string | null;
  /** Where it opens: its own existing page. */
  href: { to: "/market/$id" | "/bazaar/products/$id" | "/live/$id" | "/@{$username}"; params: Record<string, string> };
  priceCents: number | null;
  available: boolean; visibility: "public" | "followers" | "friends" | "private"; acceptsOffers?: boolean;
  signals: TrendSignal[];
};

/** Public and available only. A Vault item must also be accepting offers. */
export function trendEligible(c: TrendCandidate): boolean {
  return c.available && c.visibility === "public" && (c.source !== "vault" || c.acceptsOffers === true);
}

/**
 * Score for one product. Signals without a known person are ignored (they cannot be told apart from
 * repeats or automation); the owner's own actions are ignored; each person counts once per kind.
 * Accounts in `ignored` (currently suspended) count nothing, and a product needs interest from at
 * least `minPeople` different people, so one extra account can never make an item trend by itself.
 */
export function trendScore(c: TrendCandidate, w: TrendWeights, nowMs: number, ignored?: ReadonlySet<string>): number {
  const seen = new Set<string>(), people = new Set<string>();
  let recent = 0, earlier = 0, total = 0;
  const day = 24 * 3_600_000;
  for (const s of [...c.signals].sort((a, b) => b.at.localeCompare(a.at))) {
    if (!s.actorId || s.actorId === c.ownerId || ignored?.has(s.actorId)) continue;
    const at = Date.parse(s.at);
    if (!Number.isFinite(at) || at > nowMs || nowMs - at > w.windowHours * 3_600_000) continue;
    const key = `${s.kind}:${s.actorId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    people.add(s.actorId);
    const points = w[s.kind] * Math.pow(0.5, (nowMs - at) / (w.halfLifeHours * 3_600_000));
    total += points;
    if (nowMs - at <= day) recent += points; else if (nowMs - at <= 2 * day) earlier += points;
  }
  if (people.size < w.minPeople) return 0;
  // Recent growth: more engagement in the last day than the day before lifts the score, within a limit.
  const growth = recent > earlier ? Math.min(1, (recent - earlier) / Math.max(1, earlier)) : 0;
  return Math.round(total * (1 + w.growthBoost * growth) * 1000) / 1000;
}

export type TrendingProduct = Pick<TrendCandidate, "id" | "source" | "title" | "imageUrl" | "href" | "priceCents"> & { score: number };

/** The ranked list: eligible products with real engagement only. No engagement means not trending, never a filler. */
export function rankTrending(candidates: TrendCandidate[], w: TrendWeights, nowMs: number, limit = 10, ignored?: ReadonlySet<string>): TrendingProduct[] {
  return candidates.filter(trendEligible)
    .map((c) => ({ id: c.id, source: c.source, title: c.title, imageUrl: c.imageUrl, href: c.href, priceCents: c.priceCents, score: trendScore(c, w, nowMs, ignored) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, Math.max(1, Math.min(50, limit)));
}

export const TREND_SOURCE_LABEL: Record<TrendSource, string> = { marketplace: "Marketplace", pb_store: "PB Store", bazaar: "PB Bazaar", live: "Live", vault: "Vault" };
