import 'server-only';

import { getLiveQuotes } from '@/lib/actions/finnhub.actions';
import { getDailyBars } from '@/lib/market/daily-bars';

export type LedgerPrices = { prices: Record<string, number | null>; delayed: string[] };

// Live Finnhub quotes for what the ledger holds; a symbol Finnhub can't price falls back to Yahoo's last daily
// close, listed in `delayed` so the page can say so.
export async function getLedgerPrices(symbols: string[]): Promise<LedgerPrices> {
    if (!symbols.length) return { prices: {}, delayed: [] };
    const quotes = await getLiveQuotes(symbols);
    const delayed: string[] = [];
    const prices = Object.fromEntries(await Promise.all(symbols.map(async (s) => {
        const live = quotes[s]?.c;
        if (live) return [s, live] as const;
        const bars = await getDailyBars(s, '3mo');
        const close = bars?.at(-1)?.close ?? null;
        if (close) delayed.push(s);
        return [s, close] as const;
    })));
    return { prices, delayed: delayed.sort() };
}
