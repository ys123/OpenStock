'use server';

import { getSession } from '@/lib/better-auth/auth';
import { getUserWatchlist } from '@/lib/actions/watchlist.actions';
import { getAlphaiTickerNews } from '@/lib/actions/alphai.actions';
import { isAlphaiSymbol } from '@/lib/actions/alphai.helpers';
import { getFinnhubCompanyNews, getFinnhubMarketNews } from '@/lib/actions/finnhub.actions';
import { hasFinnhubCompanyData } from '@/lib/markets';
import { buildTopStories, type TopStories } from '@/lib/news';

// The watchlist part asks about the most recently added symbols only, which bounds the cost of a big watchlist.
const MAX_WATCHLIST_SYMBOLS = 8;
// AlphAI's free key allows 100 requests a day: 8 symbols refreshed every 3 hours is at most 64.
const ALPHAI_OVERVIEW_TTL_SECONDS = 3 * 3600;

async function watchlistSymbols(): Promise<string[]> {
    if (!(await getSession())?.user) return [];
    const items: { symbol?: string }[] = await getUserWatchlist().catch(() => []);
    const symbols = items
        .map((item) => item.symbol?.trim().toUpperCase())
        .filter((s): s is string => Boolean(s) && (hasFinnhubCompanyData(s!) || isAlphaiSymbol(s!)));
    return [...new Set(symbols)].slice(0, MAX_WATCHLIST_SYMBOLS);
}

// Top stories for the Overview: news for the signed-in user's watchlist (stock markets only), then market headlines.
// Every upstream call is cached (AlphAI 3h, Finnhub 10 min), so reloading the page costs nothing.
export async function getTopStories(category: 'stock' | 'crypto' | 'forex'): Promise<TopStories> {
    const symbols = category === 'stock' ? await watchlistSymbols() : [];
    const [perSymbol, market] = await Promise.all([
        Promise.all(symbols.map(async (symbol) => {
            const alphai = isAlphaiSymbol(symbol)
                ? (await getAlphaiTickerNews(symbol, ALPHAI_OVERVIEW_TTL_SECONDS).catch(() => null))?.items ?? []
                : [];
            // Finnhub only when AlphAI had nothing (no key, no coverage, or rate limited)
            const finnhub = alphai.length ? [] : await getFinnhubCompanyNews(symbol);
            return { symbol, alphai, finnhub };
        })),
        getFinnhubMarketNews(category === 'stock' ? 'general' : category),
    ]);
    return buildTopStories(perSymbol, market);
}
