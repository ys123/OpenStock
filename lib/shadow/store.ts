import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { shadowPredictionModel } from '@/database/models/shadow-prediction.model';
import { getDailyBarsResult } from '@/lib/market/daily-bars';
import { lastCompleteSession } from '@/lib/market/freshness';
import { buyDates, FIRST_CYCLE, nowInNewYork, shiftMonth } from '@/lib/nyse-calendar';
import { evaluateGate, type GateResult } from '@/lib/shadow/gates';
import { SHADOW_SIGNALS, SHADOW_SYMBOLS, SHADOW_TESTS, type ShadowSignal } from '@/lib/shadow/signals';
import { edgeOf, predictWeek, settleWeek, weekStartOf, type LadderLeg } from '@/lib/shadow/simulate';

export type ShadowProgress = GateResult & {
    signal: ShadowSignal;
    symbol: string;
    pending: number;
    // Only once the gate is passed: what the signal says for the newest predicted week
    suggestion: { buyDate: string; ladder: LadderLeg[] } | null;
};

const BARS_FROM = '2026-08-01'; // enough sessions before the first buy date for the 60-gap markup

// Every buy date from the first cycle up to the next one ahead of today
function plannedBuyDates(today: string): string[] {
    const out: string[] = [];
    let [y, m] = FIRST_CYCLE.split('-').map(Number);
    const [ty, tm] = today.split('-').map(Number);
    while (y * 12 + m <= ty * 12 + tm + 1) {
        out.push(...buyDates(y, m));
        [y, m] = shiftMonth(y, m, 1);
    }
    const upcoming = out.find((d) => d >= today);
    return out.filter((d) => d < today || d === upcoming);
}

// Called when /performance is read (no cron): records the prediction for every buy week once the session before it
// has closed, and settles weeks that have ended. A prediction only ever uses bars from before its buy date, so one
// recorded late still says what the signal would have said in time.
export async function syncShadow(): Promise<void> {
    const db = await connectToDatabase();
    const Shadow = shadowPredictionModel(db);
    const dates = plannedBuyDates(nowInNewYork().date);
    for (const symbol of SHADOW_SYMBOLS) {
        const result = await getDailyBarsResult(symbol, BARS_FROM).catch(() => null);
        if (!result) continue;
        // Finished sessions only: a bar for a session still trading must never settle a week or feed a prediction
        const done = lastCompleteSession();
        const bars = result.bars.filter((b) => b.date <= done);
        for (const signal of SHADOW_SIGNALS) {
            const rows = await Shadow.find({ signal, symbol }).lean();
            const have = new Map(rows.map((r) => [r.weekStart, r]));
            for (const buyDate of dates) {
                const weekStart = weekStartOf(buyDate);
                const row = have.get(weekStart);
                if (!row) {
                    const p = predictWeek(bars, buyDate);
                    if (!p) continue;
                    await Shadow.updateOne(
                        { signal, symbol, weekStart },
                        { $setOnInsert: { buyDate, predictedLimit: p.predictedLimit, predictedLadder: p.predictedLadder, ruleFillPrice: null, shadowFillPrice: null, createdAt: new Date(), settledAt: null } },
                        { upsert: true },
                    );
                } else if (row.settledAt) continue;
                const f = settleWeek(bars, buyDate);
                if (f) await Shadow.updateOne({ signal, symbol, weekStart }, { $set: { ruleFillPrice: f.ruleFill, shadowFillPrice: f.shadowFill, settledAt: new Date() } });
            }
        }
    }
}

export async function getShadowProgress(): Promise<ShadowProgress[]> {
    try { await syncShadow(); } catch (e) { console.warn('[shadow] sync failed', e instanceof Error ? e.message : e); }
    const db = await connectToDatabase();
    const Shadow = shadowPredictionModel(db);
    const out: ShadowProgress[] = [];
    for (const signal of SHADOW_SIGNALS) {
        for (const symbol of SHADOW_SYMBOLS) {
            const rows = await Shadow.find({ signal, symbol }).sort({ weekStart: 1 }).lean();
            const settled = rows.filter((r) => r.ruleFillPrice && r.shadowFillPrice);
            const gate = evaluateGate(settled.map((r) => edgeOf({ ruleFill: r.ruleFillPrice!, shadowFill: r.shadowFillPrice! })), SHADOW_TESTS);
            const newest = rows.at(-1);
            out.push({
                ...gate,
                signal,
                symbol,
                pending: rows.length - settled.length,
                suggestion: gate.passed && newest?.predictedLadder ? { buyDate: newest.buyDate, ladder: newest.predictedLadder as LadderLeg[] } : null,
            });
        }
    }
    return out;
}
