import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { AT_RISK_DAYS, NEAR_UPGRADE_SHARE, PROTECTION_DAYS, SELLER_TIERS, SELLER_TIERS_ACTIVE, TIER_WINDOW_MS, ratePct, tierByKey, tierRank } from "./sellerTiers";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const LINK = "/store?section=rate";

export type TierStanding = { sellerId: string; tier: string; protectedUntil: string | null; earnedAt: string; rollingCents: number };
export type TierChange = { id: string; sellerId: string; kind: "upgrade" | "renewal" | "downgrade"; toTier: string; toRateBps: number; protectedUntil: string | null };
export type TierReviewDeps = {
  /** Brings every seller who is due up to date; returns how many. */
  reviewDue(at: Date): Promise<number>;
  standings(): Promise<TierStanding[]>;
  /** Sales already delivered that will still count at a later moment. */
  balanceAt(sellerId: string, at: string): Promise<number>;
  changesSince(since: Date): Promise<TierChange[]>;
  /** True only the first time this notice is claimed; a repeat is never sent. */
  claim(sellerId: string, kind: string, ref: string): Promise<boolean>;
  notify(sellerId: string, body: string): Promise<void>;
};
export type TierReviewResult = { active: boolean; reviewed: number; sent: { upgraded: number; renewed: number; changed: number; nearUpgrade: number; atRisk: number }; failed: number };

/**
 * Scheduled upkeep of the seller tiers and the personal notices that go with it: a tier unlocked, protection renewed,
 * a move to a lower tier, close to the next tier, and at risk of losing a protected tier. Each notice is claimed
 * before it is sent, so a rerun never repeats one. Does nothing until the tiers are charged.
 */
export async function runSellerTierReview(deps: TierReviewDeps, now = new Date(), active: boolean = SELLER_TIERS_ACTIVE): Promise<TierReviewResult> {
  const out: TierReviewResult = { active, reviewed: 0, sent: { upgraded: 0, renewed: 0, changed: 0, nearUpgrade: 0, atRisk: 0 }, failed: 0 };
  if (!active) return out;
  out.reviewed = await deps.reviewDue(now);
  const send = async (sellerId: string, kind: string, ref: string, body: string, counter: keyof TierReviewResult["sent"]) => {
    try { if (await deps.claim(sellerId, kind, ref)) { await deps.notify(sellerId, body); out.sent[counter] += 1; } }
    catch (e) { out.failed += 1; console.error("seller tier notice failed", kind, (e as Error).message); }
  };
  for (const c of await deps.changesSince(new Date(now.getTime() - 48 * 3_600_000))) {
    const t = tierByKey(c.toTier), until = c.protectedUntil ? ` Your rate is protected until ${date(c.protectedUntil)}.` : "";
    if (c.kind === "upgrade") await send(c.sellerId, "upgraded", c.id, `You unlocked ${t.name}: your selling fee is now ${ratePct(c.toRateBps)} on new sales.${until}`, "upgraded");
    else if (c.kind === "renewal") await send(c.sellerId, "renewed", c.id, `Your ${t.name} rate of ${ratePct(c.toRateBps)} was renewed for another ${PROTECTION_DAYS} days.${until}`, "renewed");
    else await send(c.sellerId, "changed", c.id, `Your rate protection ended and your last 30 days of delivered sales earn ${t.name}: your selling fee is now ${ratePct(c.toRateBps)} on new sales. Past sales keep the fee they were charged.`, "changed");
  }
  for (const s of await deps.standings()) {
    const tier = tierByKey(s.tier), next = SELLER_TIERS[tierRank(tier.key) + 1], period = s.protectedUntil ?? `w${Math.floor(now.getTime() / TIER_WINDOW_MS)}`; // no protection period (Standard): at most one notice per 30 days
    if (next && s.rollingCents < next.minCents && s.rollingCents >= next.minCents * NEAR_UPGRADE_SHARE)
      await send(s.sellerId, "near_upgrade", `${next.key}:${period}`, `You are ${usd(next.minCents - s.rollingCents)} in delivered sales away from ${next.name} (${ratePct(next.rateBps)}).`, "nearUpgrade");
    if (s.protectedUntil && Date.parse(s.protectedUntil) - now.getTime() <= AT_RISK_DAYS * 86_400_000 && Date.parse(s.protectedUntil) > now.getTime()) {
      let balance: number;
      try { balance = await deps.balanceAt(s.sellerId, s.protectedUntil); } catch (e) { out.failed += 1; console.error("seller tier balance unreadable", (e as Error).message); continue; }
      if (balance < tier.minCents) await send(s.sellerId, "at_risk", s.protectedUntil, `Your ${tier.name} rate protection ends ${date(s.protectedUntil)}. Deliver ${usd(tier.minCents - balance)} more in eligible sales before then to keep ${ratePct(tier.rateBps)}.`, "atRisk");
    }
  }
  return out;
}

/** The real record book. Its tables exist only once the tier package is applied. */
export function tierReviewDeps(): TierReviewDeps {
  const db = supabaseAdmin as any;
  const must = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
  return {
    reviewDue: async (at) => Number(must(await db.rpc("seller_tier_review_due", { _at: at.toISOString(), _limit: 2000 })) ?? 0),
    standings: async () => {
      const rows: TierStanding[] = [];
      for (let from = 0; from < 20_000; from += 1000) {
        const page = (must(await db.from("seller_tier_status").select("seller_id,tier,protected_until,earned_at,rolling_cents").order("seller_id", { ascending: true }).range(from, from + 999)) ?? []) as any[];
        rows.push(...page.map((r) => ({ sellerId: r.seller_id, tier: r.tier, protectedUntil: r.protected_until, earnedAt: r.earned_at, rollingCents: Number(r.rolling_cents) })));
        if (page.length < 1000) break;
      }
      return rows;
    },
    balanceAt: async (sellerId, at) => Number(must(await db.rpc("seller_rolling_eligible_cents", { _seller_id: sellerId, _at: at })) ?? 0),
    changesSince: async (since) => ((must(await db.from("seller_tier_events").select("id,seller_id,kind,to_tier,to_rate_bps,protected_until").in("kind", ["upgrade", "renewal", "downgrade"]).gte("created_at", since.toISOString()).order("created_at", { ascending: true }).limit(2000)) ?? []) as any[])
      .map((r) => ({ id: r.id, sellerId: r.seller_id, kind: r.kind, toTier: r.to_tier, toRateBps: r.to_rate_bps, protectedUntil: r.protected_until })),
    claim: async (sellerId, kind, ref) => must(await db.rpc("claim_seller_tier_notice", { _seller_id: sellerId, _kind: kind, _ref: ref })) === true,
    notify: async (sellerId, body) => { must(await db.rpc("notify_user", { _user_id: sellerId, _type: "system", _category: "selling", _body: body, _link: LINK })); },
  };
}
