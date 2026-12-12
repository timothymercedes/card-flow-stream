// Pure helpers for the About section of a personal profile. Everything here is computed from records
// any visitor may already read (store reviews, public shows); nothing financial is involved.
import { SHOPPING_DEPARTMENTS } from './categoryShoppingConfig';
import { LISTING_CATEGORIES } from './listingCategories';
import { personalizationInterestLabel } from './personalizationChoices';

export type RatingSummary = { count: number; average: number | null };

/** Average of real 1–5 ratings only; no reviews means no average, never a zero score. */
export function ratingSummary(rows: ReadonlyArray<{ rating: number | string | null }>): RatingSummary {
  const ratings = rows.map(r => Number(r.rating)).filter(n => Number.isFinite(n) && n >= 1 && n <= 5);
  if (!ratings.length) return { count: 0, average: null };
  return { count: ratings.length, average: Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 };
}

export type AboutShow = { id: string; title: string; scheduled_for: string };

/** The next shows that have not started yet, soonest first. */
export function upcomingShows(rows: ReadonlyArray<AboutShow>, now: number, limit = 3): AboutShow[] {
  return rows
    .filter(r => Number.isFinite(Date.parse(r.scheduled_for)) && Date.parse(r.scheduled_for) > now)
    .sort((a, b) => Date.parse(a.scheduled_for) - Date.parse(b.scheduled_for))
    .slice(0, limit);
}

/** Readable names for saved interests; unknown saved values are dropped rather than shown as codes. */
export function interestLabels(interests: readonly string[] = []): string[] {
  const names = new Map<string, string>();
  for (const d of SHOPPING_DEPARTMENTS) names.set(d.value, d.label);
  for (const c of LISTING_CATEGORIES) if (!names.has(c.value)) names.set(c.value, c.label);
  for (const value of interests) {
    const label = personalizationInterestLabel(value);
    if (label && !names.has(value)) names.set(value, label);
  }
  return [...new Set(interests.map(v => names.get(v)).filter((v): v is string => !!v))];
}
