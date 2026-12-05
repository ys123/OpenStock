import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays, buyDates, currentCycle, cycleOfDate, withFundingChange } from '@/lib/nyse-calendar';
import { planBuyDates, shadowBuyDates, type PlanSchedule } from '@/lib/plan-dates';
import { buyInfoFor, monthCells } from '@/lib/calendar/month';
import { isOffPlanFill } from '@/lib/behavior';
import { weekBuyDate } from '@/lib/order-settings';

// Every caller's view of the buy dates, December 2026 through April 2027, from one schedule
function views(schedule: PlanSchedule) {
    const { funding, closed } = schedule;
    const months: [number, number][] = [[2026, 12], [2027, 1], [2027, 2], [2027, 3], [2027, 4]];
    // /plan and Overview order card: the cycle in force on each day (currentCycle), and each week's buy date. In a
    // boundary week (R17) the week's buy date is the first of the two, so it is checked to be one of the cycle's.
    const card: string[] = [];
    for (let d = '2026-12-01'; d <= '2027-04-30'; d = addDays(d, 1)) {
        for (const x of currentCycle(d, closed, funding)?.dates ?? []) if (x <= '2027-04-30' && !card.includes(x)) card.push(x);
        const w = weekBuyDate(d, closed, funding);
        if (w && w <= '2027-04-30' && !card.includes(w)) card.push(`not a buy date: ${w}`);
    }
    // month calendar: days marked as a buy (or a skipped buy) by buyInfoFor
    const calendar = months.flatMap(([y, m]) => monthCells(y, m).dates.filter((s) => buyInfoFor(s, closed, funding, () => ({})) !== null));
    const offPlan = planBuyDates('2027-04-30', schedule).filter((d) => d >= '2026-12-01' && d <= '2027-04-30');
    const shadow = shadowBuyDates('2027-05-01', schedule).filter((d) => d <= '2027-04-30');
    const cycles = months.flatMap(([y, m]) => buyDates(y, m, closed, funding));
    return { card: card.sort(), calendar, offPlan, shadow, cycles: cycles.filter((d) => d <= '2027-04-30') };
}

const expectAllEqual = (v: ReturnType<typeof views>) => {
    expect(v.calendar).toEqual(v.cycles);
    expect(v.offPlan).toEqual(v.cycles);
    expect(v.shadow).toEqual(v.cycles);
    expect(v.card).toEqual(v.cycles);
};

describe('one buy-date schedule for every caller (R15)', () => {
    it('agrees with the default schedule', () => {
        expectAllEqual(views({ funding: [], closed: new Set() }));
    });

    it('shadow weeks follow a new funding day from the next cycle on; this and past cycles stay (B40)', () => {
        const before = shadowBuyDates('2026-12-20', { funding: [], closed: new Set() });
        const { schedule } = withFundingChange([], 15, '2026-12-20');
        const after: PlanSchedule = { funding: schedule, closed: new Set() };
        // past and current: unchanged
        expect(shadowBuyDates('2026-12-20', after)).toEqual(before);
        // the next cycle: the order card's dates
        const jan = shadowBuyDates('2027-02-28', after).filter((d) => cycleOfDate(d, after.closed, after.funding)?.key === '2027-01');
        expect(jan).toEqual(currentCycle('2027-01-16', after.closed, after.funding)!.dates);
        expect(jan[0]).toBe('2027-01-19'); // after the 15th; MLK Day is the 18th
        expectAllEqual(views(after));
    });

    it('an extra closed day moves every caller to the same day (B41)', () => {
        const closed = new Set(['2027-01-25']);
        const v = views({ funding: [], closed });
        expectAllEqual(v);
        expect(v.cycles).not.toContain('2027-01-25');
        expect(v.cycles).toContain('2027-01-26');
        // the off-plan check: a fill on the moved day is in plan, a fill on the closed day is not in a new window
        const dates = planBuyDates('2027-02-28', { funding: [], closed });
        expect(isOffPlanFill({ id: 'a', date: '2027-01-26', symbol: 'QQQI', qty: 1 }, dates, ['QQQI'])).toBe(false);
    });

    it('no server code calls buyDates(y, m) without the schedule', () => {
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const f of readdirSync(dir)) {
                const p = join(dir, f);
                if (statSync(p).isDirectory()) walk(p);
                else if (/\.tsx?$/.test(f)) files.push(p);
            }
        };
        ['lib', 'app', 'components'].forEach(walk);
        const allowed = new Set([join('lib', 'nyse-calendar.ts'), join('lib', 'plan-dates.ts')]);
        const bad: string[] = [];
        for (const f of files) {
            if (allowed.has(f)) continue;
            const src = readFileSync(f, 'utf8');
            // two arguments only, or the closed days left out
            if (/\bbuyDates\(\s*[^,()]+,\s*[^,()]+\)/.test(src)) bad.push(`${f}: buyDates(y, m)`);
            if (/\b(buyDates|currentCycle|cycleOfDate)\([^)]*\bundefined\b/.test(src)) bad.push(`${f}: closed days left out`);
            if (/\b(currentCycle|cycleOfDate)\(\s*[^,()]+\)/.test(src)) bad.push(`${f}: no schedule`);
        }
        expect(bad).toEqual([]);
    });
});
