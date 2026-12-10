// Per-cycle review (R36, requirements §10 and §13). Pure: no database, no clock. lib/review/store.ts reads the ledger,
// the stored daily bars and the user's schedule and hands them in.
//
// A cycle runs from its d1 (first trading day after the funding day) to the day before the next cycle's d1, as
// lib/nyse-calendar.ts lays it out from the user's funding-day history and extra closed days (the same schedule /plan
// uses; R17 merges move a buy, never a cycle boundary). Per account and symbol:
//   A  = Σ(amount without fees) / Σ shares              cycle average price (fees listed apart)
//   B  = n / Σ(1/P_i)                                  daily average: P_i = close of each of the n trading days
//   p1 = open on d1
//   timing gap      = (A − B) × Q   (positive: paid more than buying every day would have)
//   split vs lump   = (p1 − A) × Q  (positive: buying weekly saved money against buying it all on d1)
// Prices and share counts are split-adjusted to the cycle's last day (splitFactor), never dividend-adjusted.

import { cycleEnd, cycleStart, FIRST_CYCLE, isTradingDay, addDays, buyDates, shiftMonth } from '@/lib/nyse-calendar';
import type { PlanSchedule } from '@/lib/plan-dates';
import type { LedgerAccount } from '@/lib/ledger/types';

export type CycleFill = { account: LedgerAccount; symbol: string; date: string; qty: number; amountCents: number; feesCents: number };
export type CycleBar = { date: string; open: number; close: number; splitFactor?: number };

export type CycleStatus = 'done' | 'running' | 'incomplete';

export type CycleRow = {
    key: string;          // 'YYYY-MM'
    d1: string;
    next: string;         // the next cycle's d1 (exclusive end)
    account: LedgerAccount;
    symbol: string;
    status: CycleStatus;  // running = not over yet; incomplete = a trading day's bar is missing
    buys: number;
    offPlan: number;      // buys on a day that is not one of the cycle's buy dates
    qty: number;          // Q, split-adjusted
    feesCents: number;
    avgA: number | null;
    avgB: number | null;
    p1: number | null;
    tradingDays: number;
    timingUsd: number | null;
    splitVsLumpUsd: number | null;
};

export type CycleBounds = { key: string; year: number; month: number; d1: string; next: string };

const pad = (n: number) => String(n).padStart(2, '0');

/** Cycle y-m on this schedule, without the FIRST_CYCLE cut-off (a review may look at fills from before the plan). */
export function cycleBounds(y: number, m: number, schedule: PlanSchedule): CycleBounds {
    return { key: `${y}-${pad(m)}`, year: y, month: m, d1: cycleStart(y, m, schedule.closed, schedule.funding), next: cycleEnd(y, m, schedule.closed, schedule.funding) };
}

/** The cycle a date falls in: d1 ≤ date < next. */
export function cycleOf(date: string, schedule: PlanSchedule): CycleBounds {
    const [y, m] = date.split('-').map(Number);
    for (let k = 0; k >= -2; k--) {
        const [cy, cm] = shiftMonth(y, m, k);
        const c = cycleBounds(cy, cm, schedule);
        if (c.d1 <= date && date < c.next) return c;
    }
    // A date before this month's d1 and after last month's end cannot happen: the cycles tile the calendar
    const [py, pm] = shiftMonth(y, m, -1);
    return cycleBounds(py, pm, schedule);
}

/** Trading days of a cycle: [d1, next). */
export function cycleTradingDays(c: Pick<CycleBounds, 'd1' | 'next'>, closed: ReadonlySet<string>): string[] {
    const out: string[] = [];
    for (let d = c.d1; d < c.next; d = addDays(d, 1)) if (isTradingDay(d, closed)) out.push(d);
    return out;
}

/** B = n / Σ(1/P_i). */
export const dailyAverage = (closes: readonly number[]): number | null =>
    closes.length && closes.every((p) => p > 0) ? closes.length / closes.reduce((s, p) => s + 1 / p, 0) : null;

/** Split factor taking a price on `date` to the basis of the cycle's last day: the product of the splits after it. */
function splitFactorAfter(date: string, bars: readonly CycleBar[]): number {
    let f = 1;
    for (const b of bars) if (b.date > date && b.splitFactor && b.splitFactor > 0 && b.splitFactor !== 1) f *= b.splitFactor;
    return f;
}

/** Gross amount of a buy in cents, without fees: the broker's amount is negative and includes them. */
const grossCents = (f: CycleFill) => -f.amountCents - Math.abs(f.feesCents);

export function reviewOneCycle(c: CycleBounds, account: LedgerAccount, symbol: string, fills: readonly CycleFill[], bars: readonly CycleBar[], schedule: PlanSchedule, today: string): CycleRow {
    const buys = fills.filter((f) => f.qty > 0 && f.date >= c.d1 && f.date < c.next);
    const days = cycleTradingDays(c, schedule.closed);
    const inCycle = bars.filter((b) => b.date >= c.d1 && b.date < c.next);
    const byDate = new Map(inCycle.map((b) => [b.date, b]));
    const planned = c.key >= FIRST_CYCLE ? new Set(buyDates(c.year, c.month, schedule.closed, schedule.funding)) : null;

    let qty = 0;
    let gross = 0;
    let fees = 0;
    for (const f of buys) {
        qty += f.qty * splitFactorAfter(f.date, inCycle);
        gross += grossCents(f);
        fees += Math.abs(f.feesCents);
    }
    const base: CycleRow = {
        key: c.key, d1: c.d1, next: c.next, account, symbol, status: 'done', buys: buys.length,
        offPlan: planned ? buys.filter((f) => !planned.has(f.date)).length : 0,
        qty, feesCents: fees, avgA: qty > 0 ? gross / 100 / qty : null, avgB: null, p1: null, tradingDays: days.length,
        timingUsd: null, splitVsLumpUsd: null,
    };
    if (today < c.next) return { ...base, status: 'running' };
    if (days.some((d) => !byDate.has(d))) return { ...base, status: 'incomplete' };

    const closes = days.map((d) => byDate.get(d)!.close / splitFactorAfter(d, inCycle));
    const B = dailyAverage(closes);
    const d1Bar = byDate.get(c.d1);
    const p1 = d1Bar ? d1Bar.open / splitFactorAfter(c.d1, inCycle) : null;
    const A = base.avgA;
    return {
        ...base, avgB: B, p1,
        timingUsd: A !== null && B !== null ? (A - B) * qty : null,
        splitVsLumpUsd: A !== null && p1 !== null ? (p1 - A) * qty : null,
    };
}

/**
 * Every cycle with at least one buy, per account and symbol, newest first. `today` is New York's date: the cycle that
 * holds it is still running and gets no verdict.
 */
export function reviewCycles(fills: readonly CycleFill[], barsBySymbol: Readonly<Record<string, readonly CycleBar[]>>, schedule: PlanSchedule, today: string): CycleRow[] {
    const groups = new Map<string, { account: LedgerAccount; symbol: string; cycles: Map<string, CycleBounds>; fills: CycleFill[] }>();
    for (const f of fills) {
        if (!(f.qty > 0)) continue;
        const symbol = f.symbol.toUpperCase();
        const id = `${f.account}:${symbol}`;
        let g = groups.get(id);
        if (!g) groups.set(id, (g = { account: f.account, symbol, cycles: new Map(), fills: [] }));
        g.fills.push({ ...f, symbol });
        const c = cycleOf(f.date, schedule);
        g.cycles.set(c.key, c);
    }
    const rows: CycleRow[] = [];
    for (const g of groups.values()) {
        const bars = [...(barsBySymbol[g.symbol] ?? [])].sort((a, b) => a.date.localeCompare(b.date));
        for (const c of g.cycles.values()) rows.push(reviewOneCycle(c, g.account, g.symbol, g.fills, bars, schedule, today));
    }
    return rows.sort((a, b) => b.key.localeCompare(a.key) || a.account.localeCompare(b.account) || a.symbol.localeCompare(b.symbol));
}

export type CycleTotals = { cycles: number; timingUsd: number; splitVsLumpUsd: number; feesCents: number; meanTimingUsd: number | null; meanSplitVsLumpUsd: number | null };

/** Sum and mean over the finished cycles (running and incomplete ones are left out). */
export function cycleTotals(rows: readonly CycleRow[]): CycleTotals {
    const done = rows.filter((r) => r.status === 'done' && r.timingUsd !== null && r.splitVsLumpUsd !== null);
    const timingUsd = done.reduce((s, r) => s + r.timingUsd!, 0);
    const splitVsLumpUsd = done.reduce((s, r) => s + r.splitVsLumpUsd!, 0);
    return {
        cycles: done.length, timingUsd, splitVsLumpUsd,
        feesCents: rows.reduce((s, r) => s + r.feesCents, 0),
        meanTimingUsd: done.length ? timingUsd / done.length : null,
        meanSplitVsLumpUsd: done.length ? splitVsLumpUsd / done.length : null,
    };
}

// --- Floor ladder (§3.7, §10): each ladder week's average price vs that week's first open ------------------------

export const LADDER_MIN_WEEKS = 26;

export type LadderWeek = { start: string; symbol: string; avg: number; firstOpen: number; diffPct: number };
export type LadderReview = { weeks: LadderWeek[]; enough: boolean; meanDiffPct: number | null };

/**
 * `weeks`: the buy dates whose week ran the ladder (the policy in force said so), one per Monday–Friday week. A week's
 * buys are the fills from its buy date to the Friday. diffPct > 0: the ladder paid more than that day's open.
 */
export function ladderReview(weeks: readonly { date: string; symbol: string }[], fills: readonly CycleFill[], barsBySymbol: Readonly<Record<string, readonly CycleBar[]>>): LadderReview {
    const out: LadderWeek[] = [];
    for (const w of weeks) {
        const friday = addDays(w.date, (5 - new Date(`${w.date}T12:00:00Z`).getUTCDay() + 7) % 7);
        const inWeek = fills.filter((f) => f.qty > 0 && f.symbol.toUpperCase() === w.symbol && f.date >= w.date && f.date <= friday);
        const qty = inWeek.reduce((s, f) => s + f.qty, 0);
        const bar = (barsBySymbol[w.symbol] ?? []).find((b) => b.date === w.date);
        if (!qty || !bar) continue;
        const avg = inWeek.reduce((s, f) => s + grossCents(f), 0) / 100 / qty;
        out.push({ start: w.date, symbol: w.symbol, avg, firstOpen: bar.open, diffPct: avg / bar.open - 1 });
    }
    const enough = out.length >= LADDER_MIN_WEEKS;
    return { weeks: out, enough, meanDiffPct: enough ? out.reduce((s, w) => s + w.diffPct, 0) / out.length : null };
}
