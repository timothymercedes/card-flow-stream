// PullBid Live Early Member Collection: the five permanent classifications and the one shared, batched read of who holds a badge.
// Recognition only. Numbers are given by the database (release-candidates/early-members); nothing here can award one.
import { supabase } from "@/integrations/supabase/client";

export type EarlyTier = "original_50" | "pioneer_100" | "elite_200" | "first_500" | "first_1000";
export type EarlyBadge = { memberNo: number; tier: EarlyTier };

export const EARLY_TIERS: Record<EarlyTier, { name: string; from: number; to: number; emblem: string; about: string }> = {
  original_50: { name: "Original 50", from: 1, to: 50, emblem: "Purple diamond", about: "One of the first 50 members of PullBid Live." },
  pioneer_100: { name: "Pioneer 100", from: 51, to: 100, emblem: "Gold crown", about: "One of the first 100 members of PullBid Live." },
  elite_200: { name: "Elite 200", from: 101, to: 200, emblem: "Platinum shield", about: "One of the first 200 members of PullBid Live." },
  first_500: { name: "First 500", from: 201, to: 500, emblem: "Bronze award", about: "One of the first 500 members of PullBid Live." },
  first_1000: { name: "First 1,000", from: 501, to: 1000, emblem: "Silver star", about: "One of the first 1,000 members of PullBid Live." },
};
export const EARLY_PERMANENCE = "Permanent and exclusive: given once by registration order, it cannot be bought, transferred or awarded, and it carries no financial benefit.";

/** The classification a membership number belongs to; none outside 1 to 1,000. */
export function earlyTier(memberNo: number): EarlyTier | null {
  if (!Number.isInteger(memberNo)) return null;
  return (Object.keys(EARLY_TIERS) as EarlyTier[]).find((t) => memberNo >= EARLY_TIERS[t].from && memberNo <= EARLY_TIERS[t].to) ?? null;
}
/** "Original 50 · #27" */
export const earlyLabel = (b: EarlyBadge) => `${EARLY_TIERS[b.tier].name} · #${b.memberNo}`;

const known = new Map<string, EarlyBadge | null>();
let waiting: { ids: Set<string>; done: Promise<void> } | null = null;

async function readBadges(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const { data, error } = await (supabase.rpc as unknown as (fn: string, args: { _ids: string[] }) => Promise<{ data: unknown; error: unknown }>)("early_member_badges", { _ids: part });
    const rows = error ? [] : ((data ?? []) as { user_id: string; member_no: number; tier: string }[]);
    for (const id of part) known.set(id, null);
    for (const r of rows) if (r.tier in EARLY_TIERS) known.set(r.user_id, { memberNo: Number(r.member_no), tier: r.tier as EarlyTier });
  }
}
/** Every name on a page asks through here; the requests made in the same moment become one read. */
export async function loadEarlyBadge(userId: string): Promise<EarlyBadge | null> {
  if (known.has(userId)) return known.get(userId) ?? null;
  if (!waiting) {
    const batch = { ids: new Set<string>(), done: Promise.resolve() };
    batch.done = new Promise<void>((resolve) => setTimeout(() => { waiting = null; void readBadges([...batch.ids]).then(resolve, resolve); }, 25));
    waiting = batch;
  }
  waiting.ids.add(userId);
  await waiting.done;
  return known.get(userId) ?? null;
}
export const peekEarlyBadge = (userId: string) => known.get(userId);
