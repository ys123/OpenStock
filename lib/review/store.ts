import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { fillModel } from '@/database/models/ledger.model';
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
