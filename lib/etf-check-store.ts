import 'server-only';
// R57: reads what the pre-add check needs and runs lib/etf-check.ts. Existing sources only: stored (or, on Starter,
// in-memory) Tiingo daily bars, Alpha Vantage ETF_PROFILE through its weekly cache, the user's withholding setting.

import { getDailyBarsResult, daysAgo, type DailyBar } from '@/lib/market/daily-bars';
import { getEtfProfile } from '@/lib/actions/fundamentals.actions';
import { readWithholding } from '@/lib/chart/store';
import { readPolicyVersions } from '@/lib/policy-store';
import { basketOf, policyAt, type PolicySettings } from '@/lib/policy';
import { etfPreCheck, weightsOf, type EtfPreCheck, type Weights } from '@/lib/etf-check';
import type { SeriesBar } from '@/lib/chart/series';

const TEN_YEARS_DAYS = 10 * 366;
/** The basket ETF the drawdown is compared with: QQQI when the basket holds it, else the basket's first. */
export const REFERENCE_ETF = 'QQQI';

const series = (bars: readonly DailyBar[]): SeriesBar[] =>
    bars.map((b) => ({ date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, divCash: b.divCash || 0, splitFactor: b.splitFactor || 1 }));

async function barsOf(symbol: string): Promise<SeriesBar[]> {
    const r = await getDailyBarsResult(symbol, daysAgo(TEN_YEARS_DAYS), { longHistory: true }).catch(() => null);
    return r ? series(r.bars) : [];
}

async function holdingsOf(symbol: string): Promise<{ weights: Weights | null; expenseRatio: number | null; netAssets: number | null }> {
    const p = await getEtfProfile(symbol).catch(() => null);
    return { weights: p?.holdings.length ? weightsOf(p.holdings) : null, expenseRatio: p?.expenseRatio ?? null, netAssets: p?.netAssets ?? null };
}

/** The check for `symbol` against `basket` (the basket in force when not given). */
export async function runEtfPreCheck(userId: string, rawSymbol: string, basketSettings?: PolicySettings | null): Promise<EtfPreCheck> {
    const symbol = rawSymbol.trim().toUpperCase();
    const settings = basketSettings ?? policyAt(await readPolicyVersions(userId), new Date()).current?.settings ?? null;
    const basket = (settings ? basketOf(settings) : [REFERENCE_ETF]).filter((s) => s !== symbol);
    const reference = basket.includes(REFERENCE_ETF) ? REFERENCE_ETF : basket[0] ?? null;
    const [bars, own, withholding, others, refBars] = await Promise.all([
        barsOf(symbol),
        holdingsOf(symbol),
        readWithholding(userId),
        Promise.all(basket.map(async (s) => [s, (await holdingsOf(s)).weights] as const)),
        reference ? barsOf(reference) : Promise.resolve([] as SeriesBar[]),
    ]);
    return etfPreCheck({
        symbol, bars, withholding, holdings: own.weights,
        basket: Object.fromEntries(others),
        reference: reference && refBars.length ? { symbol: reference, bars: refBars } : null,
        expenseRatio: own.expenseRatio, netAssets: own.netAssets,
    });
}
