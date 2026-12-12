import { describe, expect, it } from 'vitest';
import { interestLabels, ratingSummary, upcomingShows } from './profileAbout';

describe('profile About helpers', () => {
  it('shows no average when there are no reviews, never a zero score', () => {
    expect(ratingSummary([])).toEqual({ count: 0, average: null });
    expect(ratingSummary([{ rating: null }, { rating: 0 }, { rating: 9 }])).toEqual({ count: 0, average: null });
  });
  it('averages every real review, including low ones', () => {
    expect(ratingSummary([{ rating: 5 }, { rating: 1 }, { rating: '4' }])).toEqual({ count: 3, average: 3.3 });
  });
  it('lists only shows that have not started, soonest first, at most three', () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    const rows = [
      { id: 'past', title: 'Past', scheduled_for: '2026-12-09T11:59:00Z' },
      { id: 'd', title: 'D', scheduled_for: '2026-12-13T00:00:00Z' },
      { id: 'b', title: 'B', scheduled_for: '2026-12-11T00:00:00Z' },
      { id: 'a', title: 'A', scheduled_for: '2026-12-10T00:00:00Z' },
      { id: 'c', title: 'C', scheduled_for: '2026-12-12T00:00:00Z' },
      { id: 'bad', title: 'Bad', scheduled_for: 'not a date' },
    ];
    expect(upcomingShows(rows, now).map(r => r.id)).toEqual(['a', 'b', 'c']);
  });
  it('names saved interests and drops unknown values', () => {
    const labels = interestLabels(['collectibles', 'collectibles', 'not-a-real-interest']);
    expect(labels).toHaveLength(1);
    expect(labels[0]).not.toBe('collectibles');
    expect(interestLabels(['nfl', 'star_wars'])).toEqual(['NFL', 'Star Wars']);
  });
});
