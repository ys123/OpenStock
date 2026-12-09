import 'server-only';
// R27: everything one chart needs for one symbol and one user, read on the server. The series math is in
// lib/chart/series.ts; this file only gathers bars, the ledger, confirmed events and earnings dates.

import { connectToDatabase } from '@/database/mongoose';
import { cashFlowModel, fillModel } from '@/database/models/ledger.model';
import { calendarEventModel } from '@/database/models/events-calendar.model';
import { userPrefModel } from '@/database/models/user-pref.model';
import { getDailyBarsResult } from '@/lib/market/daily-bars';
import { getEarningsDates } from '@/lib/actions/finnhub.actions';
import { isFund } from '@/lib/market/is-fund';
import { volatilityRatio, REFERENCE_SYMBOL } from '@/lib/base-rates';
import { isWithholding, valueLedger, type ValueEntry } from '@/lib/ledger/value';
import { addDays, nowInNewYork } from '@/lib/nyse-calendar';
import {
    BAND_LOOKBACK, DEFAULT_WITHHOLDING, buildSeries, dividendMarkers, splitAdjusted, splitMarkers, stdev, validWithholding,
    volatilityBand, withholdingCheck, type Band, type ChartPoint, type DistributionFlow, type DividendMarker, type SeriesBar, type SplitMarker,
} from '@/lib/chart/series';
import type { EventType } from '@/lib/events/types';

export type FillMarker = { date: string; qty: number; price: number; account: string };
export type EventMarker = { date: string; type: EventType; quote: string; url: string };

export type ChartData = {
    symbol: string;
    isFund: boolean;
    points: ChartPoint[];         // daily, whole stored history
    withholding: number;          // the user's rate, 0 to 0.3
    fills: FillMarker[];          // buys, both accounts
    avgCost: number | null;       // dollars per share, held now
    heldQty: number;
    distributionsNetCents: number; // received after withholding, from the ledger
    dividends: DividendMarker[];
    splits: SplitMarker[];
    events: EventMarker[];        // confirmed only
    earnings: string[];           // stocks only
    band: Band | null;
    withholdingCheck: { actual: number; payments: number } | null;
    source: 'tiingo';
    lastDate: string;
    fetchedAt: string;
    stale: boolean;
};

/** R29: what the watch view gets. Nothing from the plan or the ledger (buys, cost, holdings, the normal range) reaches
 *  the browser on that view. */
export type WatchData = Pick<ChartData, 'symbol' | 'isFund' | 'points' | 'withholding' | 'dividends' | 'splits' | 'events' | 'earnings' | 'source' | 'lastDate' | 'fetchedAt' | 'stale'>;

export const toWatchData = (d: ChartData): WatchData => ({
    symbol: d.symbol, isFund: d.isFund, points: d.points, withholding: d.withholding, dividends: d.dividends, splits: d.splits,
    events: d.events, earnings: d.earnings, source: d.source, lastDate: d.lastDate, fetchedAt: d.fetchedAt, stale: d.stale,
});

/** The user's withholding rate (Profile), default 30%. */
export async function readWithholding(userId: string): Promise<number> {
    const db = await connectToDatabase();
    const pref = await userPrefModel(db).findOne({ userId }, { withholdingRate: 1 }).lean();
    return validWithholding(pref?.withholdingRate) ?? DEFAULT_WITHHOLDING;
}

const toSeries = (b: { date: string; open: number; high: number; low: number; close: number; divCash: number; splitFactor: number }): SeriesBar =>
    ({ date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, divCash: b.divCash || 0, splitFactor: b.splitFactor || 1 });

// σ for a symbol with under a year of history: k × the reference's last-year σ (R5's volatility ratio)
async function estimator(symbol: string) {
    if (symbol === REFERENCE_SYMBOL) return undefined;
    const ref = await getDailyBarsResult(REFERENCE_SYMBOL).catch(() => null);
    if (!ref || ref.bars.length <= BAND_LOOKBACK) return undefined;
    const refAdj = splitAdjusted(ref.bars.map(toSeries));
    const closes = refAdj.slice(-(BAND_LOOKBACK + 1)).map((b) => b.close);
    const rets: number[] = [];
    for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
    const sigmaRef = stdev(rets);
    return (adjusted: SeriesBar[]) => {
        const k = volatilityRatio(adjusted.map((b) => ({ date: b.date, close: b.close, low: b.low || b.close })), refAdj.map((b) => ({ date: b.date, close: b.close, low: b.low || b.close })));
        return k === null ? null : k * sigmaRef;
    };
}

export async function readChartData(userId: string, symbol: string): Promise<ChartData | null> {
    const result = await getDailyBarsResult(symbol);
    if (!result || !result.bars.length) return null;
    const bars = result.bars.map(toSeries);
    const today = nowInNewYork().date;
    const db = await connectToDatabase();
    const [withholding, fills, flows, events, fund] = await Promise.all([
        readWithholding(userId),
        fillModel(db).find({ userId, symbol }, { account: 1, postedDate: 1, effectiveDate: 1, qty: 1, price: 1, amountCents: 1, action: 1 }).lean(),
        cashFlowModel(db).find({ userId, symbol }, { postedDate: 1, effectiveDate: 1, amountCents: 1, action: 1, type: 1 }).lean(),
        calendarEventModel(db).find({ userId, symbol }, { _id: 0, date: 1, type: 1, quote: 1, url: 1 }).sort({ date: 1 }).lean(),
        isFund(symbol).catch(() => false),
    ]);
    const first = bars[0].date;
    const [earnings, estimate] = await Promise.all([
        fund ? Promise.resolve([] as string[]) : getEarningsDates(symbol, first < addDays(today, -365 * 5) ? addDays(today, -365 * 5) : first, addDays(today, 120)),
        bars.length > BAND_LOOKBACK ? Promise.resolve(undefined) : estimator(symbol),
    ]);

    const entries: ValueEntry[] = [
        ...fills.map((f) => ({ kind: 'fill' as const, postedDate: f.postedDate, effectiveDate: f.effectiveDate, amountCents: f.amountCents, action: f.action ?? '', symbol, qty: f.qty })),
        ...flows.map((c) => ({ kind: 'cash_flow' as const, postedDate: c.postedDate, effectiveDate: c.effectiveDate, amountCents: c.amountCents, action: c.action ?? '', symbol, type: c.type })),
    ];
    const position = valueLedger(entries, {}).positions.find((p) => p.symbol === symbol);
    const distributions: DistributionFlow[] = flows.flatMap((c): DistributionFlow[] =>
        c.type === 'distribution' ? [{ date: c.effectiveDate, amountCents: c.amountCents, kind: 'distribution' }]
            : isWithholding(c.action ?? '') ? [{ date: c.effectiveDate, amountCents: c.amountCents, kind: 'withholding' }] : []);
    const last = result.bars[result.bars.length - 1];

    return {
        symbol,
        isFund: fund,
        points: buildSeries(bars, withholding),
        withholding,
        fills: fills.filter((f) => f.qty > 0).map((f) => ({ date: f.effectiveDate, qty: f.qty, price: f.price, account: (f as { account?: string }).account ?? 'schwab' })).sort((a, b) => a.date.localeCompare(b.date)),
        avgCost: position && position.qty > 0 ? position.costCents / 100 / position.qty : null,
        heldQty: position?.qty ?? 0,
        distributionsNetCents: position?.distributionsNetCents ?? 0,
        dividends: dividendMarkers(bars),
        splits: splitMarkers(bars),
        events: events.map((e) => ({ date: e.date, type: e.type, quote: e.quote, url: e.url })),
        earnings,
        band: volatilityBand(bars, { estimate }),
        withholdingCheck: withholdingCheck(distributions, withholding, today),
        source: 'tiingo',
        lastDate: last.date,
        fetchedAt: last.fetchedAt,
        stale: result.freshness.stale,
    };
}
