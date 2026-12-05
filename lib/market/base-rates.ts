import 'server-only';
import { baseRates, estimatedBaseRates, MIN_ESTIMATE_HISTORY, MIN_HISTORY, REFERENCE_SYMBOL, type BaseRates } from '@/lib/base-rates';
import { getDailyBarsResult, getLatestStoredDate } from '@/lib/market/daily-bars';

// Base rates per symbol, from the whole stored Tiingo history (ten years for tracked symbols, about 400 days for
// others). Kept 24 hours, and worked out again as soon as a newer close is stored, so each session's close refreshes it.
const DAY_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { lastDate: string; at: number; rates: BaseRates | null }>();

export async function getBaseRates(symbol: string): Promise<BaseRates | null> {
    // A tracked symbol: check the newest stored date first (one indexed read), so a cache hit doesn't load ten years
    // of bars from Mongo every time the order card opens.
    const hit = cache.get(symbol);
    if (hit && Date.now() - hit.at < DAY_MS) {
        const latest = await getLatestStoredDate(symbol);
        if (latest && latest === hit.lastDate) return hit.rates;
    }
    const result = await getDailyBarsResult(symbol);
    const lastDate = result?.bars.at(-1)?.date;
    if (!result || !lastDate) return null;
    const again = cache.get(symbol);
    if (again && again.lastDate === lastDate && Date.now() - again.at < DAY_MS) return again.rates;
    let rates = baseRates(result.bars);
    // R5 (A15): a newly listed stock with 10 to 299 sessions gets QQQ's rates converted by volatility, marked as an estimate
    if (!rates && symbol !== REFERENCE_SYMBOL && result.bars.length >= MIN_ESTIMATE_HISTORY && result.bars.length < MIN_HISTORY) {
        const reference = await getDailyBarsResult(REFERENCE_SYMBOL).catch(() => null);
        if (reference) rates = estimatedBaseRates(result.bars, reference.bars);
    }
    cache.set(symbol, { lastDate, at: Date.now(), rates });
    return rates;
}
