import 'server-only';
// Not a 'use server' module: getDividendSummary may spend the user's Business Quant quota, so only server
// components import this.

import { getQuote } from '@/lib/actions/finnhub.actions';
import { getBusinessQuantDividends } from '@/lib/actions/fundamentals.actions';
import { getTiingoDividends } from '@/lib/market/tiingo';
import { hasFinnhubCompanyData } from '@/lib/markets';
import { normalizeYahooSymbol } from '@/lib/yahoo';
import {
    businessQuantDividends,
    dividendsFromYahooChart,
    summarizeDividends,
    yahooDividendSymbol,
    type DividendSnapshot,
    type DividendSummary,
} from '@/lib/dividends';

// Dividends are declared weeks ahead, so six hours is plenty fresh; the shared Next data cache means a symbol is
// fetched from Yahoo at most four times a day however many pages show it.
const DIVIDEND_TTL_SECONDS = 6 * 3600;

const yahooSymbolFor = (symbol: string) =>
    normalizeYahooSymbol(symbol) ?? (hasFinnhubCompanyData(symbol) ? yahooDividendSymbol(symbol) : null);

// Five years of monthly bars keep the answer small; events=div still lists every ex-date in the range.
// null = Yahoo unreachable or doesn't know the symbol.
async function getYahooDividends(symbol: string) {
    const yahooSymbol = yahooSymbolFor(symbol);
    if (!yahooSymbol) return null;
    try {
        const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1mo&range=5y&events=div`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            next: { revalidate: DIVIDEND_TTL_SECONDS },
            signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return null;
        return dividendsFromYahooChart(await res.json());
    } catch (e) {
        console.error('[dividends] Yahoo', symbol, e instanceof Error ? e.message : e);
        return null;
    }
}

// Five years of ex-dates from Tiingo's daily prices, for when Yahoo can't be reached and a Tiingo key is set.
// US symbols only; cached six hours inside lib/market/tiingo.ts.
async function getTiingoHistory(symbol: string) {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const tiingo = await getTiingoDividends(symbol);
    return tiingo ? { currency: 'USD', price: tiingo.price, payouts: tiingo.payouts } : null;
}

// The stock page card: Yahoo's history (Tiingo's when Yahoo can't be reached), Business Quant's pay dates and
// declared dividends on top when a key is set, and Business Quant alone when neither history source answers. Today's Finnhub price for the yield where there is one.
export async function getDividendSummary(symbol: string): Promise<DividendSummary | null> {
    const upper = symbol.toUpperCase();
    const us = hasFinnhubCompanyData(upper);
    const [yahoo, bqBody, quote] = await Promise.all([
        getYahooDividends(upper),
        us ? getBusinessQuantDividends(upper) : Promise.resolve(null),
        us ? getQuote(upper, 3600) : Promise.resolve(null),
    ]);
    const businessQuant = bqBody ? businessQuantDividends(bqBody) : null;
    const livePrice = typeof quote?.c === 'number' && quote.c > 0 ? quote.c : null;
    if (yahoo) {
        return summarizeDividends({ source: 'yahoo', currency: yahoo.currency, price: livePrice ?? yahoo.price, payouts: yahoo.payouts, businessQuant });
    }
    const tiingo = await getTiingoHistory(upper);
    if (tiingo) {
        return summarizeDividends({ source: 'tiingo', currency: tiingo.currency, price: livePrice ?? tiingo.price, payouts: tiingo.payouts, businessQuant });
    }
    if (businessQuant && businessQuant.payouts.length) {
        return summarizeDividends({ source: 'businessquant', currency: 'USD', price: livePrice, payouts: businessQuant.payouts, businessQuant: { ...businessQuant, payouts: [] } });
    }
    return null;
}

// Yahoo (no key, no quota) for every row of a watchlist at once; Tiingo for rows Yahoo can't answer
export async function getDividendSnapshots(symbols: string[]): Promise<Record<string, DividendSnapshot>> {
    const entries = await Promise.all(
        [...new Set(symbols.map((s) => s.toUpperCase()))].map(async (symbol) => {
            const history = (await getYahooDividends(symbol)) ?? (await getTiingoHistory(symbol));
            if (!history) return null;
            const summary = summarizeDividends({ source: 'yahoo', currency: history.currency, price: history.price, payouts: history.payouts });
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
