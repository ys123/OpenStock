// Yearly numbers for /performance → "Each year" (R37, requirements §10, §13). Pure: entries, closing prices and the
// valuation date come in from lib/review/store.ts.
//
// Cash-flow convention: money paid in (deposit, effectiveDate) is negative, money taken out positive; distributions
// stay in the account and are not external flows; the value on the valuation date (shares × close of the last full
// session + ledger cash) is positive. A calendar year starts from the value at the previous year's last session
// (negative), except in the year the account opened.

import { addDays, isTradingDay } from '@/lib/nyse-calendar';
import { isWithholding } from '@/lib/ledger/value';
import type { LedgerAccount } from '@/lib/ledger/types';
import { xirr, type Flow } from '@/lib/review/xirr';

export type AnnualEntry = {
    account: LedgerAccount;
    kind: 'fill' | 'cash_flow';
    date: string;          // effectiveDate
    amountCents: number;
    symbol?: string;
    qty?: number;
    type?: string;         // cash_flow: deposit | distribution | other
    action?: string;
    note?: string;         // a manual sell's reason
};

/** Close of `symbol` on `date` or the latest session before it; null when unknown. */
export type CloseLookup = (symbol: string, date: string) => number | null;

export type Scope = LedgerAccount | 'all';
export const SCOPES: readonly Scope[] = ['schwab', 'ibkr', 'all'];

export type Period = { from: string | null; to: string; xirr: number | null; flows: number; startCents: number | null; endCents: number | null };

export type AnnualRow = {
    year: number;
    ytd: boolean;                       // this year so far (annualised)
    xirr: Record<Scope, number | null>;
    depositsCents: number;              // net money in during the year (both accounts)
    endValueCents: number | null;       // both accounts at the year's last session (or the valuation date)
    distributionsNetCents: number;      // distributions after withholding
    sells: { date: string; symbol: string; qty: number; reason: string }[];
    reminders: number;
    /** R38: real minus shadow (the same money all in ETFs), both accounts together; absent without stock fills */
    shadow?: { valueDiffCents: number | null; xirrDiff: number | null };
};

export type AnnualReview = {
    valuationDate: string;
    sinceOpen: Record<Scope, Period | null>;
    years: AnnualRow[];
    /** R38: whether any fill is a stock (otherwise the shadow is the real portfolio and no columns are shown) */
    hasStocks?: boolean;
    sinceOpenShadow?: { valueDiffCents: number | null; xirrDiff: number | null };
};

/** The last NYSE session on or before `date`. */
export function lastSessionOnOrBefore(date: string, closed: ReadonlySet<string> = new Set()): string {
    let d = date;
    while (!isTradingDay(d, closed)) d = addDays(d, -1);
    return d;
}

const inScope = (e: AnnualEntry, s: Scope) => s === 'all' || e.account === s;
const isDeposit = (e: AnnualEntry) => e.kind === 'cash_flow' && e.type === 'deposit';

/** Shares × close + cash at the end of `date`; null when a held symbol has no price. */
export function valueAt(entries: readonly AnnualEntry[], date: string, close: CloseLookup): number | null {
    let cash = 0;
    const qty = new Map<string, number>();
    for (const e of entries) {
        if (e.date > date) continue;
        cash += e.amountCents;
        if (e.kind === 'fill' && e.symbol && e.qty) qty.set(e.symbol, (qty.get(e.symbol) ?? 0) + e.qty);
    }
    let value = cash;
    for (const [symbol, q] of qty) {
        if (Math.abs(q) < 1e-9) continue;
        const p = close(symbol, date);
        if (p === null || !(p > 0)) return null;
        value += Math.round(q * p * 100);
    }
    return value;
}

/** External flows only: deposits as they are booked (a deposit is +cash, so −amount), then the end value. */
export function periodFlows(entries: readonly AnnualEntry[], from: string | null, to: string, startCents: number | null, endCents: number | null): Flow[] {
    const flows: Flow[] = [];
    if (from && startCents) flows.push({ date: from, cents: -startCents });
    for (const e of entries) {
        if (!isDeposit(e)) continue;
        if ((from === null || e.date > from) && e.date <= to) flows.push({ date: e.date, cents: -e.amountCents });
    }
    if (endCents) flows.push({ date: to, cents: endCents });
    return flows;
}

function period(entries: readonly AnnualEntry[], from: string | null, to: string, close: CloseLookup): Period {
    const startCents = from ? valueAt(entries, from, close) : null;
    const endCents = valueAt(entries, to, close);
    const flows = periodFlows(entries, from, to, startCents, endCents);
    const missing = endCents === null || (from !== null && startCents === null);
    return { from, to, xirr: missing ? null : xirr(flows), flows: flows.length, startCents, endCents };
}

export function annualReview(input: {
    entries: readonly AnnualEntry[];
    close: CloseLookup;
    today: string;              // New York date
    closed?: ReadonlySet<string>;
    reminderDates?: readonly string[];
    /** R38: the shadow portfolio's value (cents) at the end of a date; given only when there are stock fills */
    shadowValue?: (date: string) => number | null;
}): AnnualReview {
    const closed = input.closed ?? new Set<string>();
    const valuationDate = lastSessionOnOrBefore(addDays(input.today, -1), closed);
    const entries = [...input.entries].filter((e) => e.date <= valuationDate).sort((a, b) => a.date.localeCompare(b.date));
    const sinceOpen = {} as Record<Scope, Period | null>;
    for (const s of SCOPES) {
        const mine = entries.filter((e) => inScope(e, s));
        sinceOpen[s] = mine.length ? period(mine, null, valuationDate, input.close) : null;
    }
    if (!entries.length) return { valuationDate, sinceOpen, years: [] };

    // Real minus shadow over one period of both accounts together: the same deposits, the shadow's own start and end
    const shadowDiff = (from: string | null, to: string, real: Period | null) => {
        if (!input.shadowValue || !real) return undefined;
        const start = from ? input.shadowValue(from) : null;
        const end = input.shadowValue(to);
        const sx = end === null || (from !== null && start === null) ? null : xirr(periodFlows(entries, from, to, start, end));
        return {
            valueDiffCents: real.endCents !== null && end !== null ? real.endCents - end : null,
            xirrDiff: real.xirr !== null && sx !== null ? real.xirr - sx : null,
        };
    };
    const sinceOpenShadow = shadowDiff(null, valuationDate, sinceOpen.all);

    const firstYear = Number(entries[0].date.slice(0, 4));
    const lastYear = Number(valuationDate.slice(0, 4));
    const years: AnnualRow[] = [];
    for (let y = lastYear; y >= firstYear; y--) {
        const ytd = y === lastYear;
        const to = ytd ? valuationDate : lastSessionOnOrBefore(`${y}-12-31`, closed);
        const prevEnd = lastSessionOnOrBefore(`${y - 1}-12-31`, closed);
        const xirrBy = {} as Record<Scope, number | null>;
        let allPeriod: Period | null = null;
        let allFrom: string | null = null;
        for (const s of SCOPES) {
            const mine = entries.filter((e) => inScope(e, s));
            if (!mine.length || mine[0].date > to) { xirrBy[s] = null; continue; }
            const opened = Number(mine[0].date.slice(0, 4)) === y;
            const p = period(mine, opened ? null : prevEnd, to, input.close);
            xirrBy[s] = p.xirr;
            if (s === 'all') { allPeriod = p; allFrom = opened ? null : prevEnd; }
        }
        const shadow = shadowDiff(allFrom, to, allPeriod);
        const inYear = entries.filter((e) => e.date.slice(0, 4) === String(y));
        years.push({
            year: y, ytd, xirr: xirrBy,
            depositsCents: inYear.filter(isDeposit).reduce((s, e) => s + e.amountCents, 0),
            endValueCents: valueAt(entries, to, input.close),
            distributionsNetCents: inYear
                .filter((e) => e.kind === 'cash_flow' && (e.type === 'distribution' || (!!e.symbol && isWithholding(e.action ?? ''))))
                .reduce((s, e) => s + e.amountCents, 0),
            sells: inYear.filter((e) => e.kind === 'fill' && (e.qty ?? 0) < 0)
                .map((e) => ({ date: e.date, symbol: e.symbol ?? '', qty: -(e.qty ?? 0), reason: e.note ?? '' })),
            reminders: (input.reminderDates ?? []).filter((d) => d.slice(0, 4) === String(y)).length,
            ...(shadow ? { shadow } : {}),
        });
    }
    return { valuationDate, sinceOpen, years, hasStocks: !!input.shadowValue, ...(sinceOpenShadow ? { sinceOpenShadow } : {}) };
}
