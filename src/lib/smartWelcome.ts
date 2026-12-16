// Smart Welcome / Daily Inspiration: the signed-in Home heading (client-safe, no storage, no database).
// A greeting and an original subtitle per member per LOCAL calendar day: the same all day, after every
// refresh and on every device (it depends only on the account id and the date), and a different subtitle
// on each of at least 365 days in a row. Only what the account itself states (approved seller, chosen
// interests) decides which role messages a member can get; nothing is inferred from activity or invented.
//
// The subtitles live in src/i18n/inspiration/<language>.json, built by scripts/inspiration/build.py from
// lines that carry all seven languages; the same position is the same sentence in every language. Add or
// change sentences in scripts/inspiration, never in the JSON, and keep the sizes below in step.
import { LISTING_CATEGORIES } from "./listingCategories";
import { SHOPPING_DEPARTMENTS } from "./categoryShoppingConfig";

export type RoleAudience = "seller" | "shopper" | "community" | "collector";
export type InspirationLibrary = "universal" | RoleAudience;
export type InspirationBundle = Record<InspirationLibrary, string[]>;
export const INSPIRATION_SIZES: Record<InspirationLibrary, number> = { universal: 365, seller: 60, shopper: 60, community: 60, collector: 60 };
export const INSPIRATION_LANGUAGES = ["en", "es", "fr", "de", "pt", "ja", "zh"] as const;

/** One role day a week; its audience is fixed by the calendar and the account, never by the member's current roles. */
const ROLE_EVERY_DAYS = 7;
const ROLE_ORDER: readonly RoleAudience[] = ["seller", "shopper", "community", "collector"];

export type Greeting = { title: string; plain: string };
/** title carries the member's name; plain is the same greeting when no name is known. Wording is the tx() key. */
export const GREETINGS: readonly Greeting[] = [
  { title: "Welcome back, {{name}}.", plain: "Welcome back." },
  { title: "Let’s make things happen, {{name}}!", plain: "Let’s make things happen!" },
  { title: "Make today count, {{name}}!", plain: "Make today count!" },
  { title: "Good to see you, {{name}}.", plain: "Good to see you." },
  { title: "Nice to see you, {{name}}.", plain: "Nice to see you." },
  { title: "Glad you’re here, {{name}}.", plain: "Glad you’re here." },
  { title: "Hello again, {{name}}!", plain: "Hello again!" },
  { title: "Ready when you are, {{name}}.", plain: "Ready when you are." },
  { title: "Hi, {{name}}!", plain: "Hi there!" },
  { title: "Great to have you here, {{name}}.", plain: "Great to have you here." },
  { title: "Good to have you back, {{name}}.", plain: "Good to have you back." },
  { title: "There you are, {{name}}!", plain: "There you are!" },
  { title: "Lovely to see you, {{name}}.", plain: "Lovely to see you." },
];
/** Greetings that only suit a member whose account states that interest; used on that audience's role days. */
export const ROLE_GREETINGS: Partial<Record<RoleAudience, readonly Greeting[]>> = {
  shopper: [
    { title: "Discover something new today, {{name}}.", plain: "Discover something new today." },
    { title: "Welcome in, {{name}}.", plain: "Welcome in." },
    { title: "Happy exploring, {{name}}!", plain: "Happy exploring!" },
  ],
  collector: [
    { title: "Enjoy the hunt, {{name}}.", plain: "Enjoy the hunt." },
    { title: "Here’s to your collection, {{name}}.", plain: "Here’s to your collection." },
  ],
};

export type WelcomeMember = { id: string; sellerApproved?: boolean; interests?: readonly string[] };
export type DailyWelcome = { greeting: Greeting; library: InspirationLibrary; index: number };

/** Community messages suit every member; the others need something the account itself states. */
export function welcomeAudiences(member: WelcomeMember): RoleAudience[] {
  const interests = member.interests ?? [];
  const collects = interests.some((v) => v === "collectibles" || LISTING_CATEGORIES.some((c) => c.value === v));
  const shops = interests.some((v) => v !== "collectibles" && SHOPPING_DEPARTMENTS.some((d) => d.value === v));
  return [...(member.sellerApproved ? ["seller" as const] : []), ...(shops ? ["shopper" as const] : []), "community", ...(collects ? ["collector" as const] : [])];
}

/** The member's own calendar day as a whole number: it turns over at their local midnight and counts leap days. */
export function localDayNumber(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  // Final mixing so every bit of the id reaches every bit of the result: without it, accounts that share a
  // role day also shared part of their shuffle seed and bunched onto fewer role messages (measured).
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const orders = new Map<string, number[]>();
/** The account's own fixed shuffle of 0..size-1 (same on every device; never depends on roles or the date). */
function accountOrder(id: string, name: string, size: number): number[] {
  const key = `${name}:${size}:${id}`;
  const known = orders.get(key);
  if (known) return known;
  let state = hash(key) || 1;
  const next = () => { state |= 0; state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const order = Array.from({ length: size }, (_, i) => i);
  for (let i = size - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); const a = order[i]!; order[i] = order[j]!; order[j] = a; }
  if (orders.size > 200) orders.clear();
  orders.set(key, order);
  return order;
}
const mod = (n: number, m: number) => ((n % m) + m) % m;

/**
 * Today's greeting and subtitle.
 * - Ordinary days walk the account's shuffle of the 365 universal subtitles by calendar day, so any 365
 *   days in a row are all different and the walk never restarts when roles change.
 * - One day a week is a role day whose audience comes from the calendar. A member who belongs to that
 *   audience sees the next of its messages (60 each, about 13 used a year); everyone else simply sees
 *   that day's universal subtitle. Role and universal libraries share no sentence, so nothing repeats.
 * - Greetings rotate on their own shuffle and never match the day before.
 */
export function welcomeFor(member: WelcomeMember, date: Date): DailyWelcome {
  const day = localDayNumber(date);
  const seed = hash(member.id);
  const shifted = day + (seed % ROLE_EVERY_DAYS);
  const week = Math.floor(shifted / ROLE_EVERY_DAYS);
  const audience = ROLE_ORDER[mod(week + (seed >>> 3), ROLE_ORDER.length)]!;
  const turn = Math.floor((week + (mod(seed >>> 3, ROLE_ORDER.length))) / ROLE_ORDER.length);
  const roleDay = mod(shifted, ROLE_EVERY_DAYS) === 0 && welcomeAudiences(member).includes(audience);
  const neutral = GREETINGS[accountOrder(member.id, "greeting", GREETINGS.length)[mod(day, GREETINGS.length)]!]!;
  if (!roleDay) return { greeting: neutral, library: "universal", index: accountOrder(member.id, "universal", INSPIRATION_SIZES.universal)[mod(day, INSPIRATION_SIZES.universal)]! };
  const own = ROLE_GREETINGS[audience];
  return {
    greeting: own ? own[accountOrder(member.id, `greeting-${audience}`, own.length)[mod(turn, own.length)]!]! : neutral,
    library: audience,
    index: accountOrder(member.id, audience, INSPIRATION_SIZES[audience])[mod(turn, INSPIRATION_SIZES[audience])]!,
  };
}

const loaders: Record<(typeof INSPIRATION_LANGUAGES)[number], () => Promise<{ default: InspirationBundle }>> = {
  en: () => import("@/i18n/inspiration/en.json"), es: () => import("@/i18n/inspiration/es.json"), fr: () => import("@/i18n/inspiration/fr.json"),
  de: () => import("@/i18n/inspiration/de.json"), pt: () => import("@/i18n/inspiration/pt.json"), ja: () => import("@/i18n/inspiration/ja.json"),
  zh: () => import("@/i18n/inspiration/zh.json"),
};
/** The app language as one of the seven library languages (English for anything else). */
export function inspirationLanguage(language: string | null | undefined): (typeof INSPIRATION_LANGUAGES)[number] {
  const code = (language ?? "").slice(0, 2).toLowerCase();
  return (INSPIRATION_LANGUAGES as readonly string[]).includes(code) ? (code as (typeof INSPIRATION_LANGUAGES)[number]) : "en";
}
/** Loads one language's subtitles on demand, so the library is not part of every page. */
export async function loadInspiration(language: string | null | undefined): Promise<InspirationBundle> {
  return (await loaders[inspirationLanguage(language)]()).default;
}
export function inspirationText(bundle: InspirationBundle | null | undefined, pick: Pick<DailyWelcome, "library" | "index">): string | null {
  return bundle?.[pick.library]?.[pick.index] ?? null;
}

const MAX_NAME = 28;
/**
 * The name used in the greeting: the chosen display name, else @username, else none. An email address is
 * never shown, even when it was typed in as a display name; long names are shortened.
 */
export function welcomeName(displayName: string | null | undefined, username: string | null | undefined): string | null {
  const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
  const chosen = clean(displayName);
  const user = clean(username);
  const pick = chosen && !chosen.includes("@") ? chosen : user && !user.includes("@") ? `@${user}` : "";
  if (!pick) return null;
  const chars = Array.from(pick);
  return chars.length > MAX_NAME ? `${chars.slice(0, MAX_NAME - 1).join("")}…` : pick;
}
