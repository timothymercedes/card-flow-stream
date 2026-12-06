export const PROFILE_ANALYTICS_RANGES = [7, 30, 90] as const;
export type ProfileAnalyticsRange = (typeof PROFILE_ANALYTICS_RANGES)[number];

/** Counts events per day for the last `days` days (oldest first). Events outside the window are ignored. */
export function profileActivitySeries(dates: string[], days: number, now: number): number[] {
  const series = Array.from({ length: days }, () => 0);
  for (const iso of dates) {
    const age = now - new Date(iso).getTime();
    if (!Number.isFinite(age) || age < 0) continue;
    const index = days - 1 - Math.floor(age / 86_400_000);
    if (index >= 0 && index < days) series[index] = (series[index] ?? 0) + 1;
  }
  return series;
}
