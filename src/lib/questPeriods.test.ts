import { describe, expect, it } from 'vitest';
import { crateResetsIn, currentQuestProgress, questPeriods, todaysCrateSlug } from './questPeriods';
describe('existing database quest period parity', () => {
  it('uses ISO week-year at new year rather than local week numbering', () => {
    expect(questPeriods(new Date('2027-01-01T00:01:00Z'))).toEqual({ day: '2027-01-01', week: '2026-W53' });
    expect(questPeriods(new Date('2027-01-04T00:01:00Z'))).toEqual({ day: '2027-01-04', week: '2027-W01' });
  });
  it('uses UTC day even when the browser date is the previous day', () => {
    expect(questPeriods(new Date('2026-12-08T23:30:00-05:00'))).toEqual({ day: '2026-12-09', week: '2026-W50' });
  });
  it('never overwrites a weekly quest with a day row or vice versa', () => {
    const rows = [{ quest_slug: 'daily', period_key: '2026-12-09', progress: 2 }, { quest_slug: 'daily', period_key: '2026-W50', progress: 99 }, { quest_slug: 'weekly', period_key: '2026-12-09', progress: 99 }, { quest_slug: 'weekly', period_key: '2026-W50', progress: 3 }];
    const mapped = currentQuestProgress([{ slug:'daily', kind:'daily' }, { slug:'weekly', kind:'weekly' }], rows, { day:'2026-12-09', week:'2026-W50' });
    expect(mapped['daily']?.progress).toBe(2); expect(mapped['weekly']?.progress).toBe(3);
  });
});

describe('Daily Crate cooldown and lost-reply recovery', () => {
  it('counts down to the next 00:00 UTC, the same day boundary the database uses', () => {
    expect(crateResetsIn(new Date('2026-12-09T13:50:00Z'))).toEqual({ hours: 10, minutes: 10 });
    expect(crateResetsIn(new Date('2026-12-09T23:59:30Z'))).toEqual({ hours: 0, minutes: 1 });
    expect(crateResetsIn(new Date('2026-12-10T00:00:00Z'))).toEqual({ hours: 24, minutes: 0 });
  });
  it("finds today's opening in the member's history and ignores other days and other XP", () => {
    const rows = [{ reason: 'daily_login', ref_id: '2026-12-09' }, { reason: 'crate:badge_legend', ref_id: '2026-12-09' }, { reason: 'crate:xp_small', ref_id: '2026-12-08' }];
    expect(todaysCrateSlug(rows, '2026-12-09')).toBe('badge_legend');
    expect(todaysCrateSlug(rows, '2026-12-10')).toBeNull();
  });
});
