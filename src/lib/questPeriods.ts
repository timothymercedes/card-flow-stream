/** Mirrors the existing database UTC day and ISO week keys; never creates a reward event. */
export function questPeriods(now: Date): { day: string; week: string } {
  const day = now.toISOString().slice(0, 10);
  const thursday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  const first = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((thursday.getTime() - first.getTime()) / 86400000 + 1) / 7);
  return { day, week: `${year}-W${String(week).padStart(2, '0')}` };
}
export function currentQuestProgress<T extends { quest_slug: string; period_key: string }>(quests: readonly { slug: string; kind: string }[], rows: readonly T[], periods: { day: string; week: string }): Record<string, T> {
  const expected = new Map(quests.map(q => [q.slug, q.kind === 'weekly' ? periods.week : periods.day]));
  return Object.fromEntries(rows.filter(row => row.period_key === expected.get(row.quest_slug)).map(row => [row.quest_slug, row]));
}
