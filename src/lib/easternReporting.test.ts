import {it,expect} from 'vitest';
import {easternMidnight,easternPeriod,shiftCalendarDay} from './easternReporting';
it('Eastern week starts Monday and ends Sunday, not UTC Sunday',()=>expect(easternPeriod(new Date('2026-12-07T03:00:00Z'),'week')).toEqual({since:'2026-11-30',until:'2026-12-06'}));
it('spring-forward day has 23 hours',()=>{expect(easternMidnight('2026-03-08')).toBe('2026-03-08T05:00:00.000Z');expect(easternMidnight(shiftCalendarDay('2026-03-08',1))).toBe('2026-03-09T04:00:00.000Z');});
it('fall-back day has 25 hours',()=>{expect(easternMidnight('2026-11-01')).toBe('2026-11-01T04:00:00.000Z');expect(easternMidnight('2026-11-02')).toBe('2026-11-02T05:00:00.000Z');});
it('month boundaries cross years safely',()=>expect(easternPeriod(new Date('2026-12-15T17:00:00Z'),'month')).toEqual({since:'2026-12-01',until:'2026-12-31'}));
