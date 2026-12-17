import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { runSellerTierReview, type TierChange, type TierReviewDeps, type TierStanding } from "@/lib/sellerTierNotices.server";

const NOW = new Date("2027-02-10T12:00:00Z");
function book(standings: TierStanding[], changes: TierChange[] = [], balances: Record<string, number> = {}) {
  const claimed = new Set<string>(), sent: { to: string; body: string }[] = [];
  let reviews = 0;
  const deps: TierReviewDeps = {
    reviewDue: async () => { reviews += 1; return 3; }, standings: async () => standings, changesSince: async () => changes,
    balanceAt: async (id) => balances[id] ?? 0,
    claim: async (id, kind, ref) => { const k = `${id}|${kind}|${ref}`; if (claimed.has(k)) return false; claimed.add(k); return true; },
    notify: async (to, body) => { sent.push({ to, body }); },
  };
  return { deps, sent, reviews: () => reviews };
}
const seller = (over: Partial<TierStanding>): TierStanding => ({ sellerId: "s1", tier: "standard", protectedUntil: null, earnedAt: "2027-01-01T00:00:00Z", rollingCents: 0, ...over });

describe("seller tier notices", () => {
  it("does nothing at all until the tiers are charged", async () => {
    const b = book([seller({ rollingCents: 1_400_000 })]);
    expect(await runSellerTierReview(b.deps, NOW, false)).toMatchObject({ active: false, reviewed: 0 });
    expect(b.reviews()).toBe(0); expect(b.sent).toEqual([]);
  });
  it("tells a seller within 10% of the next tier how much is left, once per period", async () => {
    const b = book([seller({ rollingCents: 1_400_000 }), seller({ sellerId: "s2", rollingCents: 1_300_000 })]);
    const first = await runSellerTierReview(b.deps, NOW, true);
    expect(first.sent.nearUpgrade).toBe(1);
    expect(b.sent).toEqual([{ to: "s1", body: "You are $1,000.00 in delivered sales away from Bronze (7%)." }]);
    expect((await runSellerTierReview(b.deps, NOW, true)).sent.nearUpgrade).toBe(0);
    expect(b.sent).toHaveLength(1);
    // A Standard seller who comes close again a 30-day window later is told again.
    expect((await runSellerTierReview(b.deps, new Date(NOW.getTime() + 31 * 86_400_000), true)).sent.nearUpgrade).toBe(1);
  });
  it("warns a seller whose protection ends within 7 days and whose remaining sales no longer qualify", async () => {
    const until = "2027-02-15T00:00:00Z";
    const b = book([
      seller({ sellerId: "risk", tier: "silver", protectedUntil: until, rollingCents: 3_600_000 }),
      seller({ sellerId: "safe", tier: "silver", protectedUntil: until, rollingCents: 3_600_000 }),
      seller({ sellerId: "far", tier: "silver", protectedUntil: "2027-03-01T00:00:00Z", rollingCents: 3_600_000 }),
    ], [], { risk: 2_000_000, safe: 3_500_000, far: 0 });
    const r = await runSellerTierReview(b.deps, NOW, true);
    expect(r.sent.atRisk).toBe(1);
    expect(b.sent).toEqual([{ to: "risk", body: "Your Silver rate protection ends Feb 14, 2027. Deliver $15,000.00 more in eligible sales before then to keep 6%." }]);
  });
  it("announces an upgrade, a renewal and a move down once each", async () => {
    const changes: TierChange[] = [
      { id: "e1", sellerId: "a", kind: "upgrade", toTier: "platinum", toRateBps: 450, protectedUntil: "2027-03-12T00:00:00Z" },
      { id: "e2", sellerId: "b", kind: "renewal", toTier: "bronze", toRateBps: 700, protectedUntil: "2027-03-12T00:00:00Z" },
      { id: "e3", sellerId: "c", kind: "downgrade", toTier: "standard", toRateBps: 800, protectedUntil: null },
    ];
    const b = book([], changes);
    expect((await runSellerTierReview(b.deps, NOW, true)).sent).toMatchObject({ upgraded: 1, renewed: 1, changed: 1 });
    expect(b.sent[0]!.body).toBe("You unlocked Platinum: your selling fee is now 4.5% on new sales. Your rate is protected until Mar 11, 2027.");
    expect(b.sent[2]!.body).toContain("Past sales keep the fee they were charged.");
    await runSellerTierReview(b.deps, NOW, true);
    expect(b.sent).toHaveLength(3);
    for (const s of b.sent) expect(s.body.length).toBeLessThanOrEqual(500);
  });
  it("one failed notice does not stop the others", async () => {
    const b = book([seller({ rollingCents: 1_400_000 }), seller({ sellerId: "s2", rollingCents: 1_450_000 })]);
    const notify = b.deps.notify; b.deps.notify = async (to, body) => { if (to === "s1") throw new Error("down"); return notify(to, body); };
    expect(await runSellerTierReview(b.deps, NOW, true)).toMatchObject({ failed: 1, sent: { nearUpgrade: 1 } });
  });
});
