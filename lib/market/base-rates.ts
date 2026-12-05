import 'server-only';
import { baseRates, type BaseRates } from '@/lib/base-rates';
import { getDailyBarsResult } from '@/lib/market/daily-bars';

// Base rates per symbol, from the whole stored Tiingo history (ten years for tracked symbols, about 400 days for
// others). Kept 24 hours, and worked out again as soon as a newer close is stored, so each session's close refreshes it.
const DAY_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { lastDate: string; at: number; rates: BaseRates | null }>();

export async function getBaseRates(symbol: string): Promise<BaseRates | null> {
    const result = await getDailyBarsResult(symbol);
    const lastDate = result?.bars.at(-1)?.date;
    if (!result || !lastDate) return null;
    const hit = cache.get(symbol);
    if (hit && hit.lastDate === lastDate && Date.now() - hit.at < DAY_MS) return hit.rates;
    const rates = baseRates(result.bars);
    cache.set(symbol, { lastDate, at: Date.now(), rates });
    return rates;
}
