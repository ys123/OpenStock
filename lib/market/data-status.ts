import 'server-only';
// What the Profile "Broker connection" card shows about market data: whether the daily bars for each ETF in the
// basket can be fetched, and how fresh they are. Stage 0's gate asks for exactly this ("can fetch daily bars for the
// symbols we hold"), on the router itself.

import { ETF_BASKET } from '@/lib/etf/basket';
import { getDailyBars } from '@/lib/market/daily-bars';
import { envApiKey, readStoredKey } from '@/lib/secrets/api-keys';

export type SymbolDataStatus =
    | { symbol: string; state: 'ok'; bars: number; lastDate: string; lastClose: number }
    | { symbol: string; state: 'empty' | 'unreachable' };

export type MarketDataStatus = { checkedAt: string; symbols: SymbolDataStatus[]; twelveData: 'user' | 'server' | 'none' };

export async function getMarketDataStatus(userId: string): Promise<MarketDataStatus> {
    const [symbols, stored] = await Promise.all([
        Promise.all(ETF_BASKET.map(async (symbol): Promise<SymbolDataStatus> => {
            const bars = await getDailyBars(symbol);
            if (bars === null) return { symbol, state: 'unreachable' };
            const last = bars[bars.length - 1];
            if (!last) return { symbol, state: 'empty' };
            return { symbol, state: 'ok', bars: bars.length, lastDate: last.date, lastClose: last.close };
        })),
        readStoredKey(userId, 'twelvedata').catch(() => ({ state: 'none' as const })),
    ]);
    const twelveData = stored.state === 'ok' ? 'user' : envApiKey('twelvedata') ? 'server' : 'none';
    return { checkedAt: new Date().toISOString(), symbols, twelveData };
}
