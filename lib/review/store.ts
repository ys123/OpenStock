import 'server-only';
import { cache } from 'react';
import { connectToDatabase } from '@/database/mongoose';
import { cashFlowModel, fillModel } from '@/database/models/ledger.model';
import { marketDailyBarModel } from '@/database/models/market-daily-bar.model';
import { requireUserIdForRead } from '@/lib/better-auth/auth';
import { getBaseRates } from '@/lib/market/base-rates';
import { REFERENCE_SYMBOL } from '@/lib/base-rates';
import { addDays, nowInNewYork } from '@/lib/nyse-calendar';
import { readPlanSchedule } from '@/lib/plan-schedule';
import { cashEntries, cycleTotals, cycleTotalsByWindow, idleCash, idleTotals, reviewCycles, type CycleBar, type CycleFill, type CycleRow, type CycleTotals, type IdleRow, type WindowTotals, type IdleTotals } from '@/lib/review/cycle';
import { buildSeries, type SeriesBar } from '@/lib/chart/series';
import { readWithholding } from '@/lib/chart/store';
import { isWithholding } from '@/lib/ledger/value';
import { policyAt, type EtfTarget } from '@/lib/policy';
import { readPolicyVersions } from '@/lib/policy-store';
import { keepByExDate, keptPayments, type WithholdingFlow } from '@/lib/review/withholding';
import type { LedgerAccount } from '@/lib/ledger/types';
import { annualReview, type AnnualEntry, type AnnualReview, type CloseLookup } from '@/lib/review/annual';

export type CycleReview = {
    rows: CycleRow[];
    totals: CycleTotals;
    /** R55: totals per limit markup window, oldest first (one entry until the window changes) */
    byWindow: WindowTotals[];
    /** "about 80% of buys fall below their price within a month": the symbol's own base rate, else QQQ's */
    touch21: { symbol: string; rate: number } | null;
    /** R50: idle cash per cycle and account, and the basket its opportunity cost is estimated with */
    idle: IdleRow[];
    idleTotals: IdleTotals;
    basket: string[];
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

export async function readReviewFills(userId: string): Promise<CycleFill[]> {
    const db = await connectToDatabase();
    const rows = await fillModel(db).find({ userId }, { account: 1, symbol: 1, effectiveDate: 1, qty: 1, amountCents: 1, feesCents: 1 }).lean();
    return rows.map((f) => ({ account: f.account as LedgerAccount, symbol: f.symbol.toUpperCase(), date: f.effectiveDate, qty: f.qty, amountCents: f.amountCents, feesCents: f.feesCents ?? 0 }));
}

/** /performance → "Each cycle" (R36). */
export async function getCycleReview(): Promise<CycleReview> {
    const userId = await requireUserIdForRead();
    const [fills, schedule, entries] = await Promise.all([readReviewFills(userId), readPlanSchedule(userId), readAnnualEntries(userId)]);
    const today = nowInNewYork().date;
    const buys = fills.filter((f) => f.qty > 0);
    const symbols = [...new Set(buys.map((f) => f.symbol))];
    const from = buys.reduce((m, f) => (f.date < m ? f.date : m), today);
    // slack before the first fill: its cycle's d1 can be up to a month earlier
    const bars = await readStoredBars(symbols, addDays(from, -40));
    const rows = reviewCycles(fills, bars, schedule, today);

    let touch21: CycleReview['touch21'] = null;
    for (const s of [...new Set([...(rows[0] ? [rows[0].symbol] : []), REFERENCE_SYMBOL])]) {
        const r = await getBaseRates(s).catch(() => null);
        if (r?.touch21 != null) { touch21 = { symbol: s, rate: r.touch21 }; break; }
    }
    const cash = cashEntries(entries);
    const firstCash = cash.reduce((m, e) => (e.date < m ? e.date : m), today);
    const basket = await basketOf(userId, buys);
    const returns = basket.length ? await basketReturns(userId, basket, addDays(firstCash, -40)) : new Map<string, number>();
    const idle = idleCash(cash, schedule, today, returns);
    return { rows, totals: cycleTotals(rows), byWindow: cycleTotalsByWindow(rows), touch21, idle, idleTotals: idleTotals(idle), basket: basket.map((b) => b.symbol) };
}

/** The ETF basket in force now (R7 weights); without a policy, the symbol bought most. */
async function basketOf(userId: string, buys: readonly CycleFill[]): Promise<EtfTarget[]> {
    const versions = await readPolicyVersions(userId).catch(() => []);
    const targets = policyAt(versions, new Date()).current?.settings.etfTargets.filter((x) => x.weight > 0) ?? [];
    if (targets.length) return targets;
    const counts = new Map<string, number>();
    for (const f of buys) if (f.account === 'schwab') counts.set(f.symbol, (counts.get(f.symbol) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    return top ? [{ symbol: top[0], weight: 10_000 }] : [];
}

/**
 * The basket's after-tax total return per trading day (R27's line with R47's kept shares), weighted by target. A day
 * some symbol has no bar for is left out.
 */
async function basketReturns(userId: string, basket: readonly EtfTarget[], from: string): Promise<Map<string, number>> {
    const db = await connectToDatabase();
    const symbols = basket.map((b) => b.symbol.toUpperCase());
    const [withholding, rows, flows] = await Promise.all([
        readWithholding(userId),
        marketDailyBarModel(db).find({ symbol: { $in: symbols }, date: { $gte: from } }, { _id: 0, symbol: 1, date: 1, open: 1, high: 1, low: 1, close: 1, divCash: 1, splitFactor: 1 }).sort({ date: 1 }).lean(),
        cashFlowModel(db).find({ userId, symbol: { $in: symbols } }, { symbol: 1, effectiveDate: 1, amountCents: 1, action: 1, type: 1 }).lean(),
    ]);
    const total = basket.reduce((s, b) => s + b.weight, 0);
    const perSymbol = basket.map((b) => {
        const symbol = b.symbol.toUpperCase();
        const bars: SeriesBar[] = rows.filter((r) => r.symbol === symbol)
            .map((r) => ({ date: r.date, open: r.open, high: r.high ?? r.close, low: r.low ?? r.close, close: r.close, divCash: r.divCash || 0, splitFactor: r.splitFactor || 1 }));
        const mine: WithholdingFlow[] = flows.filter((c) => c.symbol?.toUpperCase() === symbol).flatMap((c): WithholdingFlow[] =>
            c.type === 'distribution' ? [{ date: c.effectiveDate, amountCents: c.amountCents, kind: 'distribution' }]
                : isWithholding(c.action ?? '') ? [{ date: c.effectiveDate, amountCents: c.amountCents, kind: 'withholding' }] : []);
        const points = buildSeries(bars, withholding, keepByExDate(keptPayments(mine), bars).keep);
        const r = new Map<string, number>();
        for (let i = 1; i < points.length; i++) r.set(points[i].date, points[i].trPost / points[i - 1].trPost - 1);
        return { weight: b.weight / total, r };
    });
    const out = new Map<string, number>();
    if (!perSymbol.length) return out;
    for (const d of perSymbol[0].r.keys()) {
        if (!perSymbol.every((p) => p.r.has(d))) continue;
        out.set(d, perSymbol.reduce((s, p) => s + p.weight * p.r.get(d)!, 0));
    }
    return out;
}

/** Every fill and cash flow of the user. Wrapped in React's cache: /performance reads it for both the cycle and the
 *  yearly review in one request. */
export const readAnnualEntries = cache(async (userId: string): Promise<AnnualEntry[]> => {
    const db = await connectToDatabase();
    const [fills, flows] = await Promise.all([
        fillModel(db).find({ userId }, { account: 1, symbol: 1, effectiveDate: 1, qty: 1, amountCents: 1, note: 1 }).lean(),
        cashFlowModel(db).find({ userId }, { account: 1, symbol: 1, effectiveDate: 1, type: 1, amountCents: 1, action: 1 }).lean(),
    ]);
    return [
        ...fills.map((f) => ({ account: f.account as LedgerAccount, kind: 'fill' as const, date: f.effectiveDate, amountCents: f.amountCents, symbol: f.symbol.toUpperCase(), qty: f.qty, note: f.note })),
        ...flows.map((c) => ({ account: c.account as LedgerAccount, kind: 'cash_flow' as const, date: c.effectiveDate, amountCents: c.amountCents, symbol: (c.symbol ?? '').toUpperCase(), type: c.type, action: c.action })),
    ];
});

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
    const [entries, schedule] = await Promise.all([readAnnualEntries(userId), readPlanSchedule(userId)]);
    const first = entries.reduce((m, e) => (e.date < m ? e.date : m), '9999-12-31');
    const symbols = [...new Set(entries.filter((e) => e.kind === 'fill' && e.symbol).map((e) => e.symbol!))];
    const bars = await readStoredBars(symbols, addDays(first, -10));
    return annualReview({
        entries, close: closeLookup(bars), today: nowInNewYork().date, closed: schedule.closed,
    });
}
