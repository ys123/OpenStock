// The plan's buy dates from one schedule (R15). Every caller, on the server and in the browser, passes the same
// { funding, closed }: the funding-day history (R9) and the extra closed days added on /plan (R12), so /plan, Overview,
// the month calendar, the off-plan check and the shadow record can never lay out different buy dates.

import { buyDates, FIRST_CYCLE, shiftMonth, type FundingSchedule } from '@/lib/nyse-calendar';

export type PlanSchedule = { funding: FundingSchedule; closed: ReadonlySet<string> };
export const DEFAULT_SCHEDULE: PlanSchedule = { funding: [], closed: new Set() };

/** Every buy date from the first cycle through the month of `until` and the one after (for the last window's end). */
export function planBuyDates(until: string, schedule: PlanSchedule = DEFAULT_SCHEDULE): string[] {
    const out: string[] = [];
    let [y, m] = FIRST_CYCLE.split('-').map(Number);
    const [uy, um] = until.split('-').map(Number);
    while (y * 12 + m <= uy * 12 + um + 1) {
        out.push(...buyDates(y, m, schedule.closed, schedule.funding));
        [y, m] = shiftMonth(y, m, 1);
    }
    return out;
}

/** The shadow record's weeks: every past buy date and the next one ahead of `today`. */
export function shadowBuyDates(today: string, schedule: PlanSchedule = DEFAULT_SCHEDULE): string[] {
    const all = planBuyDates(today, schedule);
    const upcoming = all.find((d) => d >= today);
    return all.filter((d) => d < today || d === upcoming);
}
