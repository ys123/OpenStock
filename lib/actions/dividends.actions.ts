import 'server-only';
// Not a 'use server' module: these may spend Tiingo requests, so only server components import them.

import { daysAgo, getDailyBarsResult } from '@/lib/market/daily-bars';
import { getTiingoDividends } from '@/lib/market/tiingo';
import { lastCompleteIndex } from '@/lib/market/reference';
import { hasFinnhubCompanyData } from '@/lib/markets';
import { payoutsFromBars } from '@/lib/tiingo';
import { summarizeDividends, type DividendSnapshot, type DividendSummary, type Payout } from '@/lib/dividends';

const FIVE_YEARS_DAYS = 5 * 366;

// Five years of ex-dates and cash amounts from Tiingo, and the last complete close for the yield. A stored symbol
// reads the stored bars (no request); any other US symbol makes one request, cached six hours.
async function history(symbol: string, allowUnstored: boolean): Promise<{ price: number | null; payouts: Payout[] } | null> {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const daily = await getDailyBarsResult(symbol, daysAgo(FIVE_YEARS_DAYS), { storedOnly: !allowUnstored });
    if (daily?.stored) {
        const i = lastCompleteIndex(daily.bars);
        return { price: i >= 0 ? daily.bars[i].close : null, payouts: payoutsFromBars(daily.bars) };
    }
    if (!allowUnstored) return null;
    return getTiingoDividends(symbol);
}

// The stock page card
export async function getDividendSummary(symbol: string): Promise<DividendSummary | null> {
    const h = await history(symbol.toUpperCase(), true);
    return h ? summarizeDividends({ source: 'tiingo', currency: 'USD', price: h.price, payouts: h.payouts }) : null;
}

// Watchlist rows: stored symbols only (stored bars, no requests). Watchlist symbols past the plan's cap (R54: Starter
// 30 with holdings and basket) show only live prices.
export async function getDividendSnapshots(symbols: string[]): Promise<Record<string, DividendSnapshot>> {
    const entries = await Promise.all(
        [...new Set(symbols.map((s) => s.toUpperCase()))].map(async (symbol) => {
            const h = await history(symbol, false);
            if (!h) return null;
            const summary = summarizeDividends({ source: 'tiingo', currency: 'USD', price: h.price, payouts: h.payouts });
            return [symbol, {
                ttmAmount: summary.ttmAmount,
                frequency: summary.frequency,
                nextExDate: summary.next?.date ?? null,
                nextEstimated: summary.next?.estimated ?? false,
            }] as const;
        }),
    );
    return Object.fromEntries(entries.filter((e) => e !== null));
}
