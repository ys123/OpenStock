// The month calendar shared by /plan and Overview (R8). Pure: the buy dates and amounts come from the same functions
// the order card uses (cycleOfDate + monthlyPlan), so the two pages can never disagree. One marker per day, in this
// order: market closed, buy day, confirmed event, ex-dividend date. No prices and no predictions.

import { addDays, cycleOfDate, dayOfWeek, holidayOn, ymd, type FundingSchedule } from '@/lib/nyse-calendar';
import type { PlannedBuy } from '@/lib/order-calc';
import type { EventType } from '@/lib/events/types';

// `into`: a boundary-week last buy merged into that d1 (R17): no order that day, and not a missed buy.
// `from`: d1 carrying a merged last buy's amount.
export type BuyInfo =
    | { skip: true; month: number; k: number; into?: string }
    | { skip: false; month: number; index: number; count: number; amount: number; from?: string };

/**
 * What the plan does on `s`: a buy (its place in the cycle and amount in cents), a buy date skipped because the month's
 * money only covers k buys, or null (not a buy date). `over`: an amount typed in by hand for that date.
 */
export function buyInfoFor(
    s: string,
    closed: ReadonlySet<string>,
    funding: FundingSchedule | undefined,
    planFor: (key: string, dates: string[]) => Record<string, PlannedBuy & { into?: string; from?: string }>,
    over: (s: string) => number | null = () => null,
): BuyInfo | null {
    const c = cycleOfDate(s, closed, funding);
    if (!c) return null;
    const plan = planFor(c.key, c.dates);
    const p = plan[s];
    if (p?.into) return { skip: true, month: c.month, k: Object.keys(plan).length, into: p.into };
    const o = over(s);
    if (!p && o == null) return { skip: true, month: c.month, k: Object.keys(plan).length };
    return { skip: false, month: c.month, index: p?.index ?? 0, count: p?.count ?? c.dates.length, amount: o ?? p?.amount ?? 0, ...(p?.from ? { from: p.from } : {}) };
}

export type CalendarEvent = { type: EventType; symbol: string; quote: string; url: string };
export type CalendarExtras = {
    ex: Record<string, string[]>;            // date -> basket ETFs going ex-dividend (stored Tiingo bars, divCash > 0)
    events: Record<string, CalendarEvent[]>; // date -> confirmed events only
    filled: Record<string, boolean>;         // past buy date -> a Schwab buy is in the ledger for that week
    stocks?: Record<string, string[]>;       // R26: date -> stocks whose plan buys that day (event weeks skipped)
};
export const NO_EXTRAS: CalendarExtras = { ex: {}, events: {}, filled: {}, stocks: {} };

export type Mark = 'closed' | 'buy' | 'merged' | 'event' | 'ex' | null;

export function markFor(s: string, closed: ReadonlySet<string>, buy: BuyInfo | null, extras: CalendarExtras): Mark {
    if (holidayOn(s) || closed.has(s)) return 'closed';
    if (buy && !buy.skip) return 'buy';
    if (buy?.skip && buy.into) return 'merged';
    if (extras.events[s]?.length) return 'event';
    if (extras.ex[s]?.length) return 'ex';
    return null;
}

/** The month as a Monday-first grid: blank cells before the 1st, then each date. */
export function monthCells(y: number, m: number): { lead: number; dates: string[] } {
    const lead = (dayOfWeek(ymd(y, m, 1)) + 6) % 7;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { lead, dates: Array.from({ length: days }, (_, i) => ymd(y, m, i + 1)) };
}

/** The week a buy date's order belongs to: from the buy date to the next Monday (a fill in it counts as that buy). */
export const buyWeekEnd = (buyDate: string) => addDays(buyDate, 7 - ((dayOfWeek(buyDate) + 6) % 7));

/** Only http(s) links are shown. */
export const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : null);
