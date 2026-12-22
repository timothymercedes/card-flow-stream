// The top-of-site announcement for the seller launch promotion (pure, client-safe).
// Every figure comes from src/lib/introPromotion.ts, the same constants the commission rules use, so the
// strip can never advertise terms the promotion does not have. It does not enrol anyone or change a fee.
import { INTRO_PROMO_CAP_CENTS, INTRO_PROMO_DAYS, INTRO_PROMO_MIN_SALES, INTRO_PROMO_RATE } from "./introPromotion";

/** Where the strip's link goes: the page that states who qualifies and the full terms. */
export const PROMO_TERMS_PATH = "/promotions/seller-launch";

/**
 * Optional calendar window, both ends ISO dates in UTC. Empty means "no limit on that side".
 * The promotion itself has no end date on record; set endsAt here when the owner names one.
 */
export const PROMO_ANNOUNCEMENT_SCHEDULE: { startsAt: string | null; endsAt: string | null } = { startsAt: null, endsAt: null };

/** The two existing server switches the strip depends on. */
export type PromoAnnouncementState = { promoReleased: boolean; sellerSalesOpen: boolean };

export const promoFigures = () => ({
  rate: `${Math.round(INTRO_PROMO_RATE * 100)}%`,
  days: INTRO_PROMO_DAYS,
  sales: INTRO_PROMO_MIN_SALES,
  cap: `$${(INTRO_PROMO_CAP_CENTS / 100).toLocaleString("en-US")}`,
});

/** Sentences of the strip, in order. English keys of the p2 translations; {{…}} are filled from promoFigures(). */
export const PROMO_ANNOUNCEMENT_LINES = [
  "Seller launch offer: eligible new sellers pay {{rate}} commission from their first paid sale, for at least {{days}} days and until {{sales}} eligible paid sales, on up to {{cap}} in delivered sales.",
  "It starts with your first paid sale after PullBid Live approves your promotional enrollment, not when you sign up. Once per verified seller.",
  "Only sales up to {{cap}} get {{rate}}, and that limit ends the offer even during an extension; your regular selling fee applies after that. Processing fees are unchanged. Terms apply.",
] as const;
export const PROMO_ANNOUNCEMENT_CTA = "See who qualifies";

/** Pages where an offer must not compete with paying, signing in or a staff task. */
const QUIET_PREFIXES = ["/cart", "/checkout", "/bazaar/cart", "/bazaar/checkout", "/pickup", "/auth", "/reset-password", "/admin", "/store-editor", "/legal"];
export const promoQuietPath = (path: string) => QUIET_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

export function promoInSchedule(now: number, schedule = PROMO_ANNOUNCEMENT_SCHEDULE): boolean {
  const start = schedule.startsAt ? Date.parse(schedule.startsAt) : NaN;
  const end = schedule.endsAt ? Date.parse(schedule.endsAt) : NaN;
  if (schedule.startsAt && !Number.isFinite(start)) return false;
  if (schedule.endsAt && !Number.isFinite(end)) return false;
  return (!Number.isFinite(start) || now >= start) && (!Number.isFinite(end) || now < end);
}

/**
 * The offer is real only while the promotion is released AND sellers can make real sales, inside the
 * schedule. An unknown state (the check failed) counts as "not active": the strip is never shown on a guess.
 */
export function promoOfferActive(state: PromoAnnouncementState | null | undefined, now: number, schedule = PROMO_ANNOUNCEMENT_SCHEDULE): boolean {
  return !!state && state.promoReleased === true && state.sellerSalesOpen === true && promoInSchedule(now, schedule);
}

export function promoAnnouncementVisible(v: { state: PromoAnnouncementState | null | undefined; now: number; path: string; schedule?: typeof PROMO_ANNOUNCEMENT_SCHEDULE }): boolean {
  return promoOfferActive(v.state, v.now, v.schedule) && !promoQuietPath(v.path);
}

/** The Owner's own look at the strip before it is live: asked for in the address, kept for the tab. */
export const PROMO_PREVIEW_PARAM = "preview";
export const PROMO_PREVIEW_VALUE = "promo-strip";
export const PROMO_PREVIEW_KEY = "pb-promo-strip-preview";
export const PROMO_PAUSED_KEY = "pb-promo-strip-paused";
