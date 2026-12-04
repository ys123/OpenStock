import 'server-only';
// What the Profile "Broker connection" card shows about market data: whether the daily bars for each ETF in the
// basket can be fetched, and how fresh they are. Stage 0's gate asks for exactly this ("can fetch daily bars for the
// symbols we hold"), on the router itself.

import { ETF_BASKET } from '@/lib/etf/basket';
import { getDailyBarsWithSource, type DailyBarsSource } from '@/lib/market/daily-bars';
import { envApiKey, readStoredKey } from '@/lib/secrets/api-keys';

export type SymbolDataStatus =
    | { symbol: string; state: 'ok'; bars: number; lastDate: string; lastClose: number; source: DailyBarsSource }
    | { symbol: string; state: 'empty' | 'unreachable' };

type KeySource = 'user' | 'server' | 'none';

export type MarketDataStatus = { checkedAt: string; symbols: SymbolDataStatus[]; twelveData: KeySource; tiingo: KeySource };

async function keySource(userId: string, provider: 'twelvedata' | 'tiingo'): Promise<KeySource> {
    const stored = await readStoredKey(userId, provider).catch(() => ({ state: 'none' as const }));
    return stored.state === 'ok' ? 'user' : envApiKey(provider) ? 'server' : 'none';
}

export async function getMarketDataStatus(userId: string): Promise<MarketDataStatus> {
    const [symbols, twelveData, tiingo] = await Promise.all([
        Promise.all(ETF_BASKET.map(async (symbol): Promise<SymbolDataStatus> => {
            const daily = await getDailyBarsWithSource(symbol);
            if (daily === null) return { symbol, state: 'unreachable' };
            const last = daily.bars[daily.bars.length - 1];
            if (!last) return { symbol, state: 'empty' };
            return { symbol, state: 'ok', bars: daily.bars.length, lastDate: last.date, lastClose: last.close, source: daily.source };
        })),
        keySource(userId, 'twelvedata'),
        keySource(userId, 'tiingo'),
    ]);
    return { checkedAt: new Date().toISOString(), symbols, twelveData, tiingo };
}
