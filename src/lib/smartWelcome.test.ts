import { describe, expect, it } from "vitest";
import {
  GREETINGS, INSPIRATION_LANGUAGES, INSPIRATION_SIZES, ROLE_GREETINGS, inspirationLanguage, inspirationText, loadInspiration,
  localDayNumber, welcomeAudiences, welcomeFor, welcomeName, type InspirationBundle, type InspirationLibrary, type WelcomeMember,
} from "./smartWelcome";
import en from "@/i18n/inspiration/en.json";
import es from "@/i18n/inspiration/es.json";
import fr from "@/i18n/inspiration/fr.json";
import de from "@/i18n/inspiration/de.json";
import pt from "@/i18n/inspiration/pt.json";
import ja from "@/i18n/inspiration/ja.json";
import zh from "@/i18n/inspiration/zh.json";
import p2es from "@/i18n/p2/es.json";
import p2fr from "@/i18n/p2/fr.json";
import p2de from "@/i18n/p2/de.json";
import p2pt from "@/i18n/p2/pt.json";
import p2ja from "@/i18n/p2/ja.json";
import p2zh from "@/i18n/p2/zh.json";

const BUNDLES: Record<string, InspirationBundle> = { en, es, fr, de, pt, ja, zh };
const LIBRARIES = Object.keys(INSPIRATION_SIZES) as InspirationLibrary[];
const from = (y: number, m: number, d: number, n: number) => new Date(y, m, d + n, 9, 30);
const key = (w: { library: string; index: number }) => `${w.library}:${w.index}`;
const plain: WelcomeMember = { id: "user-plain" };
const shopper: WelcomeMember = { id: "user-shopper", interests: ["electronics"] };
const collector: WelcomeMember = { id: "user-collector", interests: ["pokemon"] };
const seller: WelcomeMember = { id: "user-seller", sellerApproved: true, interests: ["pokemon", "gaming"] };
const MEMBERS = [plain, shopper, collector, seller, { id: "3f6c1c1e-8a55-4c57-9c0e-0d1f6f1b2a10", sellerApproved: true }];
const normal = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, " ").trim();

describe("Daily Inspiration library", () => {
  it("holds 365 universal subtitles and 60 per audience, 605 in all, in every language", () => {
    expect(INSPIRATION_SIZES).toEqual({ universal: 365, seller: 60, shopper: 60, community: 60, collector: 60 });
    expect(Object.keys(BUNDLES)).toEqual([...INSPIRATION_LANGUAGES]);
    for (const [code, bundle] of Object.entries(BUNDLES)) {
      for (const lib of LIBRARIES) expect(bundle[lib], `${code} ${lib}`).toHaveLength(INSPIRATION_SIZES[lib]);
      expect(LIBRARIES.reduce((n, lib) => n + bundle[lib].length, 0)).toBe(605);
    }
  });
  it("never repeats a sentence within a language, even with different punctuation or capitals", () => {
    for (const [code, bundle] of Object.entries(BUNDLES)) {
      const all = LIBRARIES.flatMap((lib) => bundle[lib]);
      expect(all.every((s) => s.trim().length > 3), code).toBe(true);
      expect(new Set(all.map(normal)).size, code).toBe(605);
    }
  });
  it("avoids superficial variants: no two English subtitles share the same opening five words", () => {
    const openings = LIBRARIES.flatMap((lib) => en[lib]).map((s) => normal(s).split(" ").slice(0, 5).join(" ")).filter((s) => s.split(" ").length === 5);
    expect(new Set(openings).size).toBe(openings.length);
  });
  it("keeps every English subtitle free of pressure, promises, figures, names and quoted authors", () => {
    for (const s of LIBRARIES.flatMap((lib) => en[lib])) {
      expect(s, s).not.toMatch(/\b(buy|buying|purchase|spend|spending|sale|sell|selling|deal|deals|discount|profit|earn|earnings|money|guarantee|guaranteed|win|bid|bidding|limited|you (have|just)? ?(sold|bought|earned|won))\b/i);
      expect(s, s).not.toMatch(/[0-9$%]|["“”]|—|\{\{/);
      expect(s.length, s).toBeLessThanOrEqual(80);
    }
  });
});

describe("Daily Inspiration sequence", () => {
  it("shows a different subtitle on each of 365 days in a row, from any start date", () => {
    for (const member of MEMBERS) for (const [y, m, d] of [[2026, 11, 11], [2027, 0, 1], [2028, 1, 1], [2031, 6, 19]] as const) {
      const year = Array.from({ length: 365 }, (_, i) => key(welcomeFor(member, from(y, m, d, i))));
      expect(new Set(year).size, `${member.id} from ${y}-${m + 1}-${d}`).toBe(365);
    }
  });
  it("shows a different sentence in every language over the same 365 days", () => {
    for (const bundle of Object.values(BUNDLES)) {
      const year = Array.from({ length: 365 }, (_, i) => inspirationText(bundle, welcomeFor(seller, from(2026, 11, 11, i))));
      expect(year.every(Boolean)).toBe(true);
      expect(new Set(year).size).toBe(365);
    }
  });
  it("starts the universal cycle again after exactly 365 days", () => {
    for (let i = 0; i < 400; i++) {
      const a = welcomeFor(plain, from(2026, 11, 11, i));
      if (a.library === "universal") {
        const b = welcomeFor(plain, from(2026, 11, 11, i + 365));
        if (b.library === "universal") expect(b.index).toBe(a.index);
      }
    }
    const used = new Set(Array.from({ length: 365 * 8 }, (_, i) => welcomeFor(plain, from(2026, 11, 11, i))).filter((w) => w.library === "universal").map((w) => w.index));
    expect(used.size).toBe(365);
  });
  it("counts leap days as their own day", () => {
    expect(localDayNumber(new Date(2028, 1, 29))).toBe(localDayNumber(new Date(2028, 1, 28)) + 1);
    expect(localDayNumber(new Date(2028, 2, 1))).toBe(localDayNumber(new Date(2028, 1, 29)) + 1);
    expect(localDayNumber(new Date(2029, 0, 1)) - localDayNumber(new Date(2028, 0, 1))).toBe(366);
    const days = [new Date(2028, 1, 28, 12), new Date(2028, 1, 29, 12), new Date(2028, 2, 1, 12)].map((d) => key(welcomeFor(seller, d)));
    expect(new Set(days).size).toBe(3);
    const leapYear = Array.from({ length: 366 }, (_, i) => key(welcomeFor(shopper, from(2028, 0, 1, i))));
    expect(new Set(leapYear.slice(0, 365)).size).toBe(365);
    expect(new Set(leapYear.slice(1)).size).toBe(365);
  });
  it("stays the same all day, after a refresh and on another device", () => {
    const morning = welcomeFor(seller, new Date(2026, 11, 11, 0, 0, 1));
    expect(welcomeFor(seller, new Date(2026, 11, 11, 13, 45))).toEqual(morning);
    expect(welcomeFor({ ...seller }, new Date(2026, 11, 11, 23, 59, 59))).toEqual(morning);
  });
  it("turns over at the member's local midnight, across month ends and clock changes", () => {
    expect(localDayNumber(new Date(2026, 11, 12, 0, 0, 0))).toBe(localDayNumber(new Date(2026, 11, 11, 23, 59, 59)) + 1);
    expect(key(welcomeFor(seller, new Date(2026, 11, 12, 0, 0, 1)))).not.toBe(key(welcomeFor(seller, new Date(2026, 11, 11, 23, 59, 59))));
    expect(localDayNumber(new Date(2027, 0, 1))).toBe(localDayNumber(new Date(2026, 11, 31)) + 1);
    expect(localDayNumber(new Date(2027, 2, 15))).toBe(localDayNumber(new Date(2027, 2, 14)) + 1);
    expect(localDayNumber(new Date(2027, 10, 8))).toBe(localDayNumber(new Date(2027, 10, 7)) + 1);
  });
  it("does not restart or repeat when roles change part-way through the year", () => {
    const base = { id: "role-changer" };
    const stages: WelcomeMember[] = [base, { ...base, interests: ["electronics"] }, { ...base, sellerApproved: true, interests: ["electronics", "pokemon"] }, base];
    const year = Array.from({ length: 365 }, (_, i) => welcomeFor(stages[Math.floor(i / 92)]!, from(2026, 11, 11, i)));
    expect(new Set(year.map(key)).size).toBe(365);
    // every ordinary day shows exactly what the member would have seen with no role change at all
    const never = Array.from({ length: 365 }, (_, i) => welcomeFor({ ...base, interests: [] }, from(2026, 11, 11, i)));
    year.forEach((w, i) => { if (w.library === "universal" && never[i]!.library === "universal") expect(w.index).toBe(never[i]!.index); });
  });
  it("gives role messages only to members whose account states that role", () => {
    expect(welcomeAudiences(plain)).toEqual(["community"]);
    expect(welcomeAudiences(shopper)).toEqual(["shopper", "community"]);
    expect(welcomeAudiences(collector)).toEqual(["community", "collector"]);
    expect(welcomeAudiences(seller)).toEqual(["seller", "shopper", "community", "collector"]);
    expect(welcomeAudiences({ id: "p", sellerApproved: false })).not.toContain("seller");
    const seen = (m: WelcomeMember) => new Set(Array.from({ length: 730 }, (_, i) => welcomeFor(m, from(2026, 11, 11, i)).library));
    expect([...seen(plain)].sort()).toEqual(["community", "universal"]);
    expect([...seen(shopper)].sort()).toEqual(["community", "shopper", "universal"]);
    expect([...seen(seller)].sort()).toEqual(["collector", "community", "seller", "shopper", "universal"]);
  });
  it("keeps role days to about one a week and never repeats a role message within a year", () => {
    const year = Array.from({ length: 365 }, (_, i) => welcomeFor(seller, from(2026, 11, 11, i)));
    const role = year.filter((w) => w.library !== "universal");
    expect(role.length).toBeGreaterThanOrEqual(52);
    expect(role.length).toBeLessThanOrEqual(53);
    expect(new Set(role.map(key)).size).toBe(role.length);
  });
  it("gives different members different days", () => {
    const same = Array.from({ length: 60 }, (_, i) => key(welcomeFor(plain, from(2026, 11, 11, i))) === key(welcomeFor({ id: "someone-else" }, from(2026, 11, 11, i)))).filter(Boolean).length;
    expect(same).toBeLessThan(5);
  });
});

describe("Smart Welcome greeting", () => {
  it("rotates separately from the subtitle and never matches the day before", () => {
    for (const member of MEMBERS) {
      const days = Array.from({ length: 400 }, (_, i) => welcomeFor(member, from(2026, 11, 11, i)));
      days.slice(1).forEach((w, i) => expect(w.greeting.title).not.toBe(days[i]!.greeting.title));
      expect(GREETINGS.length % 7).not.toBe(0);
      for (const g of GREETINGS) expect(days.some((w) => w.greeting === g), g.title).toBe(true);
      // the same greeting comes back with a different subtitle
      const first = days.findIndex((w, i) => i > 0 && w.greeting === days[0]!.greeting);
      expect(key(days[first]!)).not.toBe(key(days[0]!));
    }
  });
  it("uses interest greetings only for members with that interest", () => {
    const titles = (m: WelcomeMember) => new Set(Array.from({ length: 730 }, (_, i) => welcomeFor(m, from(2026, 11, 11, i)).greeting.title));
    const roleTitles = Object.values(ROLE_GREETINGS).flatMap((list) => (list ?? []).map((g) => g.title));
    for (const t of roleTitles) expect(titles(plain).has(t)).toBe(false);
    expect(titles(collector).has("Enjoy the hunt, {{name}}.")).toBe(true);
    expect(titles(collector).has("Welcome in, {{name}}.")).toBe(false);
    expect(titles(shopper).has("Welcome in, {{name}}.")).toBe(true);
  });
  it("has every greeting in all six other languages, keeping the name placeholder", () => {
    const all = [...GREETINGS, ...Object.values(ROLE_GREETINGS).flatMap((list) => list ?? [])];
    for (const [code, bundle] of Object.entries({ es: p2es, fr: p2fr, de: p2de, pt: p2pt, ja: p2ja, zh: p2zh } as Record<string, Record<string, string>>)) {
      for (const g of all) {
        expect(bundle[g.title], `${code}: ${g.title}`).toContain("{{name}}");
        expect(bundle[g.plain], `${code}: ${g.plain}`).toBeTruthy();
        expect(bundle[g.plain]).not.toContain("{{");
      }
    }
    for (const g of all) { expect(g.title).toContain("{{name}}"); expect(g.plain).not.toContain("{{"); }
  });
  it("uses the chosen display name, then the username, and never an email address", () => {
    expect(welcomeName("Silvestre", "timmy013120")).toBe("Silvestre");
    expect(welcomeName("  ", "timmy013120")).toBe("@timmy013120");
    expect(welcomeName(null, null)).toBeNull();
    expect(welcomeName("someone@example.com", "member1")).toBe("@member1");
    expect(welcomeName("someone@example.com", "agent-test+1@example.com")).toBeNull();
  });
  it("shortens a very long name", () => {
    const name = welcomeName("A".repeat(100), "x");
    expect(Array.from(name ?? "")).toHaveLength(28);
    expect(name?.endsWith("…")).toBe(true);
  });
  it("falls back to English for an unknown language and to nothing when the library is not loaded", async () => {
    expect(inspirationLanguage("es-MX")).toBe("es");
    expect(inspirationLanguage("ko")).toBe("en");
    expect(inspirationLanguage(undefined)).toBe("en");
    expect((await loadInspiration("xx")).universal[0]).toBe(en.universal[0]);
    expect((await loadInspiration("ja")).seller).toHaveLength(60);
    expect(inspirationText(null, { library: "universal", index: 0 })).toBeNull();
    expect(inspirationText(en, { library: "universal", index: 9999 })).toBeNull();
  });
});
