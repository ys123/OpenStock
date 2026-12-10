// Reminders and the conditions under which the order card shows no order (R39; requirements §6, §7.1, §9, §15 #10).
// Pure: dates, amounts and ledger facts come in. Reminders only show on the page (no push, no email); the server logs
// each one that fires as a `reminder` behavior event, so the yearly review can count them (R37).

import { addDays, buyDates, isTradingDay, shiftMonth, type FundingSchedule } from '@/lib/nyse-calendar';
import { boundaryOf, isMerged, type BoundaryChoices } from '@/lib/boundary';

/** A buy with no fill this many trading days after its buy date gets the "not filled" reminder. */
export const UNFILLED_ALERT_TRADING_DAYS = 2;
/** The order card hides its limit and quantity when the last Schwab CSV import is older than this. */
export const IMPORT_STALE_DAYS = 35;
/** A stock share this far from the reference share (either way) is flagged on /plan. */
export const STOCK_SHARE_TOLERANCE = 0.05;
/** The ladder sweep re-buys what's left at the previous close × (1 + this). */
export const SWEEP_MARKUP = 0.005;
/** New York market open, in minutes after midnight. */
export const OPEN_MINUTES = 9 * 60 + 30;

export const REMINDER_KINDS = ['unfilled', 'ladder_sweep', 'stock_share', 'import_stale', 'cash_short'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

/** Trading days strictly after `from`, up to and including `to`. */
export function tradingDaysBetween(from: string, to: string, closed: ReadonlySet<string> = new Set()): number {
    let n = 0;
    for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isTradingDay(d, closed)) n++;
    return n;
}

/**
 * The buy that should have filled by now and hasn't (requirements §8.5: a fill belongs to a buy from its buy date up to
 * the next buy date, same account). `buyDates` are the plan's dates after boundary merges, sorted. Returns the latest
 * such buy date whose window is still open today, or null. `fillDates` are Schwab buy fills.
 */
export function unfilledBuy(input: { buyDates: readonly string[]; fillDates: readonly string[]; today: string; closed?: ReadonlySet<string> }): { date: string; next: string | null } | null {
    const closed = input.closed ?? new Set<string>();
    const dates = [...input.buyDates].sort();
    for (let i = dates.length - 1; i >= 0; i--) {
        const d = dates[i];
        if (d >= input.today) continue;
        const next = dates[i + 1] ?? null;
        if (next !== null && next <= input.today) return null; // a newer buy date has arrived: that card covers it
        if (tradingDaysBetween(d, input.today, closed) < UNFILLED_ALERT_TRADING_DAYS) return null;
        const filled = input.fillDates.some((f) => f >= d && (next === null || f < next));
        return filled ? null : { date: d, next };
    }
    return null;
}

/** The last trading day of the Monday–Friday week holding `date`. */
export function lastTradingDayOfWeek(date: string, closed: ReadonlySet<string> = new Set()): string | null {
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
    const friday = addDays(date, 5 - dow);
    for (let d = friday; d >= addDays(friday, -4); d = addDays(d, -1)) if (isTradingDay(d, closed)) return d;
    return null;
}

/**
 * Floor ladder (§3.7 step 3): on the week's last trading day, before the open, cancel the legs that didn't fill and buy
 * what's left at the previous close × 1.005. Returns the amount to re-buy (cents) when that's due, else null.
 */
export function ladderSweep(input: { ladder: boolean; weekBuyDate: string | null; today: string; minutesNY: number; weekAmountCents: number; filledCents: number; closed?: ReadonlySet<string> }): { remainingCents: number } | null {
    // The sweep is for legs left over from an earlier day of the week: a buy on the week's last trading day has none yet
    if (!input.ladder || !input.weekBuyDate || input.today <= input.weekBuyDate) return null;
    if (lastTradingDayOfWeek(input.weekBuyDate, input.closed) !== input.today) return null;
    if (input.minutesNY >= OPEN_MINUTES) return null;
    const remainingCents = input.weekAmountCents - Math.max(0, input.filledCents);
    return remainingCents > 0 ? { remainingCents } : null;
}

export type StockShare = { share: number; deviation: number; alert: boolean; months: number | null; direction: 'etf' | 'stock' | null };

/**
 * Stock share S/T (no cash) against the reference share s (requirements §10). Off by more than 5 points: how many months
 * of buying only one side brings it back, prices unchanged; m = this month's investment.
 *   too much stock → buy only ETFs:   n = ceil((S/s − T) / m)
 *   too little     → buy only stocks: n = ceil((s·T − S) / ((1 − s)·m))
 */
export function stockShare(S: number, T: number, s: number, m: number): StockShare | null {
    if (!(T > 0) || !(s > 0 && s < 1)) return null;
    const share = S / T;
    const deviation = share - s;
    const alert = Math.abs(deviation) > STOCK_SHARE_TOLERANCE + 1e-12;
    if (!alert) return { share, deviation, alert, months: null, direction: null };
    const direction = deviation > 0 ? 'etf' : 'stock';
    const months = !(m > 0) ? null : direction === 'etf' ? Math.ceil((S / s - T) / m - 1e-9) : Math.ceil((s * T - S) / ((1 - s) * m) - 1e-9);
    return { share, deviation, alert, months, direction };
}

/** Days between two YYYY-MM-DD dates. */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** 'never' (no CSV ever: the card still works with a typed amount), 'stale' (more than 35 days: no limit or quantity), 'ok'. */
export function importState(lastImportDate: string | null, today: string): { state: 'never' | 'stale' | 'ok'; days: number | null } {
    if (!lastImportDate) return { state: 'never', days: null };
    const days = daysBetween(lastImportDate, today);
    return { state: days > IMPORT_STALE_DAYS ? 'stale' : 'ok', days };
}

/** The order's reserved total (limit × shares) is more than the ledger's Schwab cash. Unknown cash never blocks. */
export const cashShort = (reservedCents: number, cashCents: number | null) => cashCents !== null && reservedCents > cashCents;

/**
 * The buy dates that place an order, last cycle's and this one's (R17): a merged last buy orders nothing (its money goes
 * with d1), so it is left out and its fill window runs on to d1.
 */
export function orderingBuyDates(today: string, closed: ReadonlySet<string>, funding: FundingSchedule, choices: BoundaryChoices): string[] {
    const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    const out: string[] = [];
    for (let k = -2; k <= 1; k++) {
        const [cy, cm] = shiftMonth(y, m, k);
        for (const d of buyDates(cy, cm, closed, funding)) {
            const b = boundaryOf(d, closed, funding);
            if (b && b.last === d && isMerged(b, choices)) continue;
            out.push(d);
        }
    }
    return [...new Set(out)].sort();
}

export type CardGate = { kind: 'import_stale'; days: number } | { kind: 'cash_short'; reservedCents: number; cashCents: number } | null;

/**
 * Whether the order card may show its limit, quantity and copy buttons (requirements §7.1, §15 #10). The stale import
 * comes first: with the ledger out of date, its cash says nothing about this order either.
 */
export function cardGate(input: { importState: ReturnType<typeof importState>; reservedCents: number; cashCents: number | null }): CardGate {
    if (input.importState.state === 'stale') return { kind: 'import_stale', days: input.importState.days ?? 0 };
    if (cashShort(input.reservedCents, input.cashCents)) return { kind: 'cash_short', reservedCents: input.reservedCents, cashCents: input.cashCents! };
    return null;
}
