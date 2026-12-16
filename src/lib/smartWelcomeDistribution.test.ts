// Per-member diversity of Daily Inspiration: the subtitle must depend on the account, never on the date alone.
// These tests measure how a crowd of synthetic accounts spreads over the library on the same day. They assert
// generous bounds (collisions are expected once there are more members than sentences) and print the measured figures.
import { describe, expect, it } from "vitest";
import { INSPIRATION_SIZES, welcomeFor, type WelcomeMember } from "./smartWelcome";

// Deterministic synthetic account ids in the same shape as real ones (opaque UUIDs), plus near-identical sequential ids.
function ids(count: number, salt: number): string[] {
  let s = salt >>> 0;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s; };
  const hex = (n: number) => Array.from({ length: n }, () => (next() >>> 28).toString(16)).join("");
  return Array.from({ length: count }, () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`);
}
const DATES = [new Date(2026, 11, 11, 9), new Date(2027, 0, 1, 9), new Date(2027, 5, 15, 9), new Date(2028, 1, 29, 9), new Date(2029, 9, 31, 9), new Date(2031, 6, 4, 9)];
const key = (w: { library: string; index: number }) => `${w.library}:${w.index}`;
function spread(members: WelcomeMember[], date: Date) {
  const counts = new Map<string, number>();
  for (const m of members) { const k = key(welcomeFor(m, date)); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const top = Math.max(...counts.values());
  return { distinct: counts.size, topShare: top / members.length, counts };
}
const measured: string[] = [];

describe("Daily Inspiration is different per member on the same day", () => {
  it("spreads 5,000 accounts with no stated role over the whole general library on every sample date", () => {
    const members = ids(5000, 7).map((id) => ({ id }));
    for (const date of DATES) {
      const general = members.filter((m) => welcomeFor(m, date).library === "universal");
      const s = spread(general, date);
      const expected = general.length / INSPIRATION_SIZES.universal;
      const chi = [...Array(INSPIRATION_SIZES.universal).keys()].reduce((sum, i) => sum + ((s.counts.get(`universal:${i}`) ?? 0) - expected) ** 2 / expected, 0);
      measured.push(`${date.toDateString()}: ${general.length} accounts on a general day used ${s.distinct}/365 subtitles; most common shown to ${(s.topShare * 100).toFixed(2)}% (even share ${(100 / 365).toFixed(2)}%); chi-square ${chi.toFixed(0)} (364 expected)`);
      expect(s.distinct).toBe(365);
      expect(s.topShare).toBeLessThan(0.01);
      expect(chi).toBeLessThan(480); // well inside what an even spread produces (mean 364, sd about 27)
    }
  });
  it("is never a single message of the day: 365 accounts already see well over 200 different subtitles", () => {
    for (const date of DATES) {
      const s = spread(ids(365, 99).map((id) => ({ id })), date);
      measured.push(`${date.toDateString()}: 365 accounts saw ${s.distinct} different subtitles (an ideal random spread gives about 231)`);
      expect(s.distinct).toBeGreaterThan(200);
      expect(s.topShare).toBeLessThan(0.03);
    }
  });
  it("gives two given accounts the same subtitle on only a small share of days", () => {
    const pairs = ids(400, 3);
    let same = 0, total = 0;
    for (let p = 0; p < 200; p++) for (let d = 0; d < 365; d += 5) {
      total++;
      if (key(welcomeFor({ id: pairs[2 * p]! }, new Date(2026, 11, 11 + d, 9))) === key(welcomeFor({ id: pairs[2 * p + 1]! }, new Date(2026, 11, 11 + d, 9)))) same++;
    }
    measured.push(`pairs: two accounts matched on ${same} of ${total} account-days (${((same / total) * 100).toFixed(2)}%; chance level is about 0.27%)`);
    expect(same / total).toBeLessThan(0.01);
  });
  it("does not collapse accounts with the same role onto one subtitle", () => {
    const groups: Record<string, WelcomeMember[]> = {
      seller: ids(3000, 11).map((id) => ({ id, sellerApproved: true })),
      shopper: ids(3000, 12).map((id) => ({ id, interests: ["electronics"] })),
      collector: ids(3000, 13).map((id) => ({ id, interests: ["pokemon"] })),
      "all roles": ids(3000, 14).map((id) => ({ id, sellerApproved: true, interests: ["electronics", "pokemon"] })),
    };
    for (const [name, members] of Object.entries(groups)) for (const date of [DATES[0]!, DATES[3]!]) {
      const all = spread(members, date);
      const roleDay = members.filter((m) => welcomeFor(m, date).library !== "universal");
      const byLibrary = new Map<string, WelcomeMember[]>();
      for (const m of roleDay) { const l = welcomeFor(m, date).library; byLibrary.set(l, [...(byLibrary.get(l) ?? []), m]); }
      const parts = [...byLibrary.entries()].map(([l, ms]) => { const s = spread(ms, date); 
        // few accounts land on one audience's role day at once, so compare with what an even random spread would give
        const size = INSPIRATION_SIZES[l as keyof typeof INSPIRATION_SIZES];
        const even = size * (1 - Math.exp(-ms.length / size));
        expect(s.distinct, `${name} ${l}`).toBeGreaterThan(even * 0.85);
        expect(s.topShare, `${name} ${l}`).toBeLessThan(Math.max(0.08, 6 / ms.length));
        return `${l} ${ms.length} accounts over ${s.distinct}/60 (even spread ${even.toFixed(0)})`;
      });
      measured.push(`${date.toDateString()} ${name}: 3,000 accounts saw ${all.distinct} different subtitles; most common ${(all.topShare * 100).toFixed(2)}%; ${((roleDay.length / members.length) * 100).toFixed(1)}% on a role message (${parts.join(", ") || "none"})`);
      expect(all.distinct).toBeGreaterThan(365);
      expect(all.topShare).toBeLessThan(0.01);
      // role days are spread over the week, not the same weekday for everyone
      expect(roleDay.length / members.length).toBeLessThan(0.2);
    }
  });
  it("still differs for ids that are almost identical (sequential or one character apart)", () => {
    const sequential = Array.from({ length: 2000 }, (_, i) => ({ id: `00000000-0000-4000-a000-${String(i).padStart(12, "0")}` }));
    for (const date of [DATES[0]!, DATES[2]!]) {
      const s = spread(sequential.filter((m) => welcomeFor(m, date).library === "universal"), date);
      measured.push(`${date.toDateString()}: 2,000 sequential ids used ${s.distinct}/365 general subtitles; most common ${(s.topShare * 100).toFixed(2)}%`);
      expect(s.distinct).toBeGreaterThan(355);
      expect(s.topShare).toBeLessThan(0.012);
      const neighbours = sequential.slice(0, 1999).filter((m, i) => key(welcomeFor(m, date)) === key(welcomeFor(sequential[i + 1]!, date))).length;
      expect(neighbours).toBeLessThan(30);
    }
  });
  it("keeps each of many accounts free of repeats for 365 days and identical on a second device", () => {
    for (const id of ids(150, 21)) {
      const member = { id, sellerApproved: true, interests: ["electronics", "pokemon"] };
      const year = Array.from({ length: 365 }, (_, i) => key(welcomeFor(member, new Date(2027, 2, 1 + i, 9))));
      expect(new Set(year).size).toBe(365);
      expect(key(welcomeFor({ ...member }, new Date(2027, 2, 1, 23, 59)))).toBe(year[0]);
    }
  });
  it("uses nothing about the member except the account id and stated roles", () => {
    const a = welcomeFor({ id: "x", interests: [] }, DATES[0]!);
    expect(welcomeFor({ id: "x", interests: [], email: "a@example.com", username: "someone" } as WelcomeMember, DATES[0]!)).toEqual(a);
    console.log(`\nMeasured diversity\n${measured.join("\n")}`);
  });
});
