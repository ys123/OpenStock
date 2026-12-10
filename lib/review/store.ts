import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { cashFlowModel, fillModel } from '@/database/models/ledger.model';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { marketDailyBarModel } from '@/database/models/market-daily-bar.model';
import { requireUserIdForRead } from '@/lib/better-auth/auth';
import { getBaseRates } from '@/lib/market/base-rates';
import { REFERENCE_SYMBOL } from '@/lib/base-rates';
import { addDays, nowInNewYork } from '@/lib/nyse-calendar';
import { planBuyDates } from '@/lib/plan-dates';
import { readPlanSchedule } from '@/lib/plan-schedule';
import { policyAt, settingsInForce } from '@/lib/policy';
import { readPolicyVersions } from '@/lib/policy-store';
import { cycleTotals, ladderReview, reviewCycles, type CycleBar, type CycleFill, type CycleRow, type CycleTotals, type LadderReview } from '@/lib/review/cycle';
import type { LedgerAccount } from '@/lib/ledger/types';
import { annualReview, type AnnualEntry, type AnnualReview, type CloseLookup } from '@/lib/review/annual';
import { hasStockFills, shadowValueAt, type ShadowInput } from '@/lib/review/shadow-portfolio';
import { readWithholding } from '@/lib/chart/store';
import { basketOf } from '@/lib/policy';

export type CycleReview = {
    rows: CycleRow[];
    totals: CycleTotals;
    ladder: LadderReview | null;
    /** "about 80% of buys fall below their price within a month": the symbol's own base rate, else QQQ's */
    touch21: { symbol: string; rate: number } | null;
};

/** Stored daily bars only: the review never asks Tiingo for anything (the order card and the daily fill do that). */
export async function readStoredBars(symbols: readonly string[], from: string): Promise<Record<string, CycleBar[]>> {
    if (!symbols.length) return {};
    const db = await connectToDatabase();
    const rows = await marketDailyBarModel(db)
        .find({ symbol: { $in: [...symbols] }, date: { $gte: from } }, { _id: 0, symbol: 1, date: 1, open: 1, close: 1, splitFactor: 1 })
        .sort({ date: 1 }).lean();
    const out: Record<string, CycleBar[]> = {};
    for (const r of rows) (out[r.symbol] ??= []).push({ date: r.date, open: r.open, close: r.close, splitFactor: r.splitFactor });
    return out;
}

/** Ex-dates and divCash from stored bars (R38: the shadow's ETFs the real ledger never paid on). */
export async function readStoredDividends(symbols: readonly string[], from: string): Promise<Record<string, { date: string; perShare: number }[]>> {
    if (!symbols.length) return {};
    const db = await connectToDatabase();
    const rows = await marketDailyBarModel(db).find({ symbol: { $in: [...symbols] }, date: { $gte: from }, divCash: { $gt: 0 } }, { _id: 0, symbol: 1, date: 1, divCash: 1 }).sort({ date: 1 }).lean();
    const out: Record<string, { date: string; perShare: number }[]> = {};
    for (const r of rows) (out[r.symbol] ??= []).push({ date: r.date, perShare: r.divCash });
    return out;
}

export async function readReviewFills(userId: string): Promise<CycleFill[]> {
    const db = await connectToDatabase();
    const rows = await fillModel(db).find({ userId }, { account: 1, symbol: 1, effectiveDate: 1, qty: 1, amountCents: 1, feesCents: 1 }).lean();
    return rows.map((f) => ({ account: f.account as LedgerAccount, symbol: f.symbol.toUpperCase(), date: f.effectiveDate, qty: f.qty, amountCents: f.amountCents, feesCents: f.feesCents ?? 0 }));
}

/** /performance → "Each cycle" (R36). */
export async function getCycleReview(): Promise<CycleReview> {
    const userId = await requireUserIdForRead();
    const [fills, schedule, versions] = await Promise.all([readReviewFills(userId), readPlanSchedule(userId), readPolicyVersions(userId).catch(() => [])]);
    const today = nowInNewYork().date;
    const buys = fills.filter((f) => f.qty > 0);
    const symbols = [...new Set(buys.map((f) => f.symbol))];
    const from = buys.reduce((m, f) => (f.date < m ? f.date : m), today);
    // slack before the first fill: its cycle's d1 can be up to a month earlier
    const bars = await readStoredBars(symbols, addDays(from, -40));
    const rows = reviewCycles(fills, bars, schedule, today);

    // Ladder weeks: past buy dates whose policy (at that day's New York open) said 'ladder'
    const weeks = planBuyDates(today, schedule)
        .filter((d) => d < today && settingsInForce(policyAt(versions, new Date(`${d}T14:30:00Z`)).current).orderType === 'ladder')
        .flatMap((d) => symbols.map((symbol) => ({ date: d, symbol })));
    const ladder = weeks.length ? ladderReview(weeks, fills, bars) : null;

    let touch21: CycleReview['touch21'] = null;
    for (const s of [...new Set([...(rows[0] ? [rows[0].symbol] : []), REFERENCE_SYMBOL])]) {
        const r = await getBaseRates(s).catch(() => null);
        if (r?.touch21 != null) { touch21 = { symbol: s, rate: r.touch21 }; break; }
    }
    return { rows, totals: cycleTotals(rows), ladder: ladder && ladder.weeks.length ? ladder : null, touch21 };
}

export async function readAnnualEntries(userId: string): Promise<AnnualEntry[]> {
    const db = await connectToDatabase();
    const [fills, flows] = await Promise.all([
        fillModel(db).find({ userId }, { account: 1, symbol: 1, effectiveDate: 1, qty: 1, amountCents: 1, note: 1 }).lean(),
        cashFlowModel(db).find({ userId }, { account: 1, symbol: 1, effectiveDate: 1, type: 1, amountCents: 1, action: 1 }).lean(),
    ]);
    return [
        ...fills.map((f) => ({ account: f.account as LedgerAccount, kind: 'fill' as const, date: f.effectiveDate, amountCents: f.amountCents, symbol: f.symbol.toUpperCase(), qty: f.qty, note: f.note })),
        ...flows.map((c) => ({ account: c.account as LedgerAccount, kind: 'cash_flow' as const, date: c.effectiveDate, amountCents: c.amountCents, symbol: (c.symbol ?? '').toUpperCase(), type: c.type, action: c.action })),
    ];
}

/** Close on or before a date, from bars sorted oldest first. */
export function closeLookup(bars: Readonly<Record<string, readonly CycleBar[]>>): CloseLookup {
    return (symbol, date) => {
        const list = bars[symbol];
        if (!list?.length) return null;
        let lo = 0;
        let hi = list.length - 1;
        if (list[0].date > date) return null;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (list[mid].date <= date) lo = mid;
            else hi = mid - 1;
        }
        return list[lo].close;
    };
}

/** /performance → "Each year" (R37). */
export async function getAnnualReview(): Promise<AnnualReview> {
    const userId = await requireUserIdForRead();
    const db = await connectToDatabase();
    const [entries, schedule, reminders, versions, withholding] = await Promise.all([
        readAnnualEntries(userId),
        readPlanSchedule(userId),
        behaviorEventModel(db).find({ userId, type: 'reminder' }, { date: 1, at: 1 }).lean(),
        readPolicyVersions(userId).catch(() => []),
        readWithholding(userId).catch(() => 0.3),
    ]);
    const first = entries.reduce((m, e) => (e.date < m ? e.date : m), '9999-12-31');
    // ETFs: every symbol any policy version's basket named, and everything bought at Schwab (ETF only, R7)
    const etfs = new Set<string>([
        ...versions.flatMap((v) => basketOf(v.settings)).map((s) => s.toUpperCase()),
        ...entries.filter((e) => e.kind === 'fill' && e.account === 'schwab' && e.symbol).map((e) => e.symbol!),
    ]);
    const isEtf = (s: string) => etfs.has(s);
    const basketAt = (date: string) => settingsInForce(policyAt(versions, new Date(`${date}T21:00:00Z`)).current).etfTargets;
    const symbols = [...new Set([...entries.filter((e) => e.kind === 'fill' && e.symbol).map((e) => e.symbol!), ...etfs])];
    const bars = await readStoredBars(symbols, addDays(first, -10));
    const close = closeLookup(bars);
    let shadowValue: ((date: string) => number | null) | undefined;
    if (hasStockFills(entries, isEtf)) {
        const divs = await readStoredDividends([...etfs], addDays(first, -10));
        const shadow: ShadowInput = { entries, isEtf, close, dividends: (s) => divs[s] ?? [], basketAt, withholding };
        shadowValue = (date) => shadowValueAt(shadow, date);
    }
    return annualReview({
        entries, close, today: nowInNewYork().date, closed: schedule.closed, shadowValue,
        reminderDates: reminders.map((r) => r.date ?? new Date(r.at).toISOString().slice(0, 10)),
    });
}
