import 'server-only';
// What the Profile "Broker connection" card shows about market data: for each tracked symbol, the newest stored
// Tiingo bar and whether it is current; when each source (Tiingo, Finnhub, Alpha Vantage) last answered; and how
// many Tiingo requests the server made in the last hour and day (acceptance A4), kept across restarts in
// provider_events (R3). Reading it makes no requests to the sources.

import { connectToDatabase } from '@/database/mongoose';
import { fillModel } from '@/database/models/ledger.model';
import { watchlistModel } from '@/database/models/watchlist.model';
import { getStoredLatest, getTrackedSymbols } from '@/lib/market/daily-bars';
import { readPolicySymbols } from '@/lib/policy-store';
import { assessFreshness } from '@/lib/market/freshness';
import { getProviderHealth, type DataProvider, type ProviderHealth } from '@/lib/market/provider-health';
import { getTiingoUsage, restoreTiingoBudget } from '@/lib/market/tiingo';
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

// The tracked set is built from every account's ledger and watchlists, so this row lists only the symbols that are
// this user's own (held, watched) or in this user's ETF basket: another account's holdings never show up here.
async function ownSymbols(userId: string): Promise<Set<string>> {
    try {
        const db = await connectToDatabase();
        const [held, watched] = await Promise.all([
            fillModel(db).distinct('symbol', { userId }) as Promise<string[]>,
            watchlistModel(db).distinct('symbol', { userId }) as Promise<string[]>,
        ]);
        return new Set([...held, ...watched].map((s) => String(s).toUpperCase()));
    } catch {
        return new Set();
    }
}

export async function getMarketDataStatus(userId: string): Promise<MarketDataStatus> {
    const [all, own, basket] = await Promise.all([getTrackedSymbols(), ownSymbols(userId), readPolicySymbols(userId)]);
    const tracked = all.filter((s) => own.has(s) || basket.includes(s));
    const [latest, tiingo, alphavantage, health] = await Promise.all([
        getStoredLatest(tracked),
        keySource(userId, 'tiingo'),
        keySource(userId, 'alphavantage'),
        getProviderHealth(),
        restoreTiingoBudget(),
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
        health,
        tiingoUsage: getTiingoUsage(),
        keys: { tiingo, alphavantage, finnhub },
    };
}
