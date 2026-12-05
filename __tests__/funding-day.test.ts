import { describe, expect, it } from 'vitest';
import { buyDates, currentCycle, cycleStart, fundingDayFor, withFundingChange, type FundingSchedule } from '@/lib/nyse-calendar';
import { planBuyDates } from '@/lib/behavior';

describe('funding day (R9)', () => {
    it('defaults to the 8th: the 2026-12 cycle and the next d1 (B17)', () => {
        expect(buyDates(2026, 12)).toEqual(['2026-12-09', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04']);
        expect(buyDates(2027, 1)[0]).toBe('2027-01-11'); // the 9th is a Saturday
        expect(currentCycle('2026-12-05')).toMatchObject({ key: '2026-12', next: '2026-12-09' });
    });

    it('applies a change from the next cycle only, and leaves this one as it was (B18)', () => {
        const before = buyDates(2026, 12);
        const { schedule, from } = withFundingChange([], 15, '2026-12-10');
        expect(from).toBe('2027-01');
        expect(schedule).toEqual([{ from: '2027-01', day: 15 }]);
        expect(buyDates(2026, 12, undefined, schedule)).toEqual(before);
        expect(fundingDayFor('2026-12', schedule)).toBe(8);
        expect(fundingDayFor('2027-03', schedule)).toBe(15);
        // Jan 15 2027 is a Friday, Jan 18 is MLK day: d1 = Jan 19; Feb: after the 15th (Mon 15 = Presidents' Day) = 16th
        expect(buyDates(2027, 1, undefined, schedule)[0]).toBe('2027-01-19');
        expect(buyDates(2027, 2, undefined, schedule)[0]).toBe('2027-02-16');
        // A second change in the same cycle replaces the pending one
        expect(withFundingChange(schedule, 3, '2026-12-20').schedule).toEqual([{ from: '2027-01', day: 3 }]);
    });

    it('moving the day earlier never cuts into the cycle already running', () => {
        const { schedule } = withFundingChange([], 2, '2026-12-10');
        // December ends at its own next-month d1 (Jan 11 by the 8th); January cannot start before that
        expect(buyDates(2026, 12, undefined, schedule).at(-1)).toBe('2027-01-04');
        expect(cycleStart(2027, 1, undefined, schedule)).toBe('2027-01-11');
        expect(buyDates(2027, 2, undefined, schedule)[0]).toBe('2027-02-03');
    });

    it('handles weekends, holidays and day 28 in February (B20)', () => {
        const day = (d: number): FundingSchedule => [{ from: '2026-12', day: d }];
        expect(buyDates(2027, 2, undefined, day(28))[0]).toBe('2027-03-01'); // Feb 28 2027 is a Sunday
        expect(buyDates(2028, 2, undefined, day(28))[0]).toBe('2028-02-29'); // leap year: the 29th is a Tuesday
        expect(buyDates(2026, 12, undefined, day(24))[0]).toBe('2026-12-28'); // 25th Christmas, then the weekend
        expect(buyDates(2027, 6, undefined, day(18))[0]).toBe('2027-06-21'); // Fri 18th = Juneteenth observed, so after it
        expect(buyDates(2027, 1, undefined, day(1))[0]).toBe('2027-01-04'); // Jan 1 holiday; Saturday 2nd
    });

    it('feeds the off-plan check and the order card from the same schedule (B19)', () => {
        const schedule: FundingSchedule = [{ from: '2027-01', day: 15 }];
        const plan = planBuyDates('2027-01-31', { funding: schedule, closed: new Set() });
        expect(plan).toContain('2027-01-19');
        expect(plan).not.toContain('2027-01-11');
        expect(currentCycle('2027-01-12', undefined, schedule)).toMatchObject({ key: '2027-01', next: '2027-01-19' });
    });
});
