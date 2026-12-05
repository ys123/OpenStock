import 'server-only';
// What the Profile "Broker connection" card shows about market data: for each tracked symbol, the newest stored
// Tiingo bar and whether it is current; when each source (Tiingo, Finnhub, Alpha Vantage) last answered; and how
// many Tiingo requests the server made in the last hour and day (acceptance A4). Reading it makes no requests.

import { getStoredLatest, getTrackedSymbols } from '@/lib/market/daily-bars';
import { assessFreshness } from '@/lib/market/freshness';
import { getProviderHealth, type DataProvider, type ProviderHealth } from '@/lib/market/provider-health';
import { getTiingoUsage } from '@/lib/market/tiingo';
import { envApiKey, readStoredKey } from '@/lib/secrets/api-keys';

export type SymbolDataStatus =
    | { symbol: string; state: 'ok' | 'stale'; bars: number; lastDate: string; lastClose: number; fetchedAt: string }
    | { symbol: string; state: 'empty' };

type KeySource = 'user' | 'server' | 'none';

export type MarketDataStatus = {
    checkedAt: string;
    expected: string; // last complete session
    symbols: SymbolDataStatus[];
    health: Record<DataProvider, ProviderHealth>;
    tiingoUsage: { hour: number; day: number; hourlyBudget: number; dailyBudget: number };
    keys: { tiingo: KeySource; alphavantage: KeySource; finnhub: 'server' | 'none' };
};

async function keySource(userId: string, provider: 'tiingo' | 'alphavantage'): Promise<KeySource> {
    const stored = await readStoredKey(userId, provider).catch(() => ({ state: 'none' as const }));
    return stored.state === 'ok' ? 'user' : envApiKey(provider) ? 'server' : 'none';
}

export async function getMarketDataStatus(userId: string): Promise<MarketDataStatus> {
    const tracked = await getTrackedSymbols();
    const [latest, tiingo, alphavantage] = await Promise.all([
        getStoredLatest(tracked),
        keySource(userId, 'tiingo'),
        keySource(userId, 'alphavantage'),
    ]);
    const now = new Date();
    const symbols = tracked.map((symbol): SymbolDataStatus => {
        const l = latest[symbol];
        if (!l) return { symbol, state: 'empty' };
        const fresh = assessFreshness(l.date, now);
        return { symbol, state: fresh.stale ? 'stale' : 'ok', bars: l.count, lastDate: l.date, lastClose: l.close, fetchedAt: l.fetchedAt };
    });
    const finnhub = (process.env.FINNHUB_API_KEYS || process.env.FINNHUB_API_KEY || process.env.NEXT_PUBLIC_FINNHUB_API_KEY || '').trim() ? 'server' : 'none';
    return {
        checkedAt: now.toISOString(),
        expected: assessFreshness(null, now).expected,
        symbols,
        health: getProviderHealth(),
        tiingoUsage: getTiingoUsage(),
        keys: { tiingo, alphavantage, finnhub },
    };
}
