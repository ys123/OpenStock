import 'server-only';
// What the Profile "Broker connection" card shows about market data: for each tracked symbol, the newest stored
// Tiingo bar and whether it is current; when each source (Tiingo, Finnhub, Alpha Vantage) last answered; and how
// many Tiingo requests the server made in the last hour and day (acceptance A4), kept across restarts in
// provider_events (R3). Reading it makes no requests to the sources.

import { connectToDatabase } from '@/database/mongoose';
import { fillModel } from '@/database/models/ledger.model';
import { marketBarStatusModel, type BarFailureReason } from '@/database/models/market-bar-status.model';
import { watchlistModel } from '@/database/models/watchlist.model';
import { getStoredLatest, getTrackedSymbols } from '@/lib/market/daily-bars';
import { readPolicySymbols } from '@/lib/policy-store';
import { assessFreshness } from '@/lib/market/freshness';
import { getProviderHealth, type DataProvider, type ProviderHealth } from '@/lib/market/provider-health';
import { getTiingoUsage, restoreTiingoBudget } from '@/lib/market/tiingo';
import type { TiingoPlan } from '@/lib/tiingo-plan';
import { envApiKey, readStoredKey, tiingoCredentialsFor } from '@/lib/secrets/api-keys';

// R18: the last failed request for the symbol, if it is newer than its last success; `requested` false = never asked
// Tiingo yet (it waits for the next fill run).
export type BarFailure = { reason: BarFailureReason; at: string };
export type SymbolDataStatus =
    | { symbol: string; state: 'ok' | 'stale'; bars: number; lastDate: string; lastClose: number; fetchedAt: string; failure?: BarFailure }
    | { symbol: string; state: 'empty'; requested: boolean; failure?: BarFailure };

type KeySource = 'user' | 'server' | 'none';

export type MarketDataStatus = {
    checkedAt: string;
    expected: string; // last complete session
    symbols: SymbolDataStatus[];
    health: Record<DataProvider, ProviderHealth>;
    tiingoUsage: { hour: number; day: number; hourlyBudget: number; dailyBudget: number; plan: TiingoPlan };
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

type BarStatus = { requested: boolean; failure?: BarFailure };
async function barStatuses(symbols: string[]): Promise<Record<string, BarStatus>> {
    const out: Record<string, BarStatus> = {};
    try {
        const db = await connectToDatabase();
        const rows = await marketBarStatusModel(db).find({ symbol: { $in: symbols } }, { _id: 0 }).lean();
        for (const r of rows) {
            const failedAt = r.lastError && r.lastErrorAt ? new Date(r.lastErrorAt) : null;
            const newer = failedAt && (!r.lastSuccessAt || failedAt > new Date(r.lastSuccessAt));
            out[r.symbol] = { requested: true, ...(newer ? { failure: { reason: r.lastError!, at: failedAt!.toISOString() } } : {}) };
        }
    } catch { /* status only */ }
    return out;
}

export async function getMarketDataStatus(userId: string): Promise<MarketDataStatus> {
    const [all, own, basket] = await Promise.all([getTrackedSymbols(), ownSymbols(userId), readPolicySymbols(userId)]);
    const tracked = all.filter((s) => own.has(s) || basket.includes(s));
    const [latest, tiingo, alphavantage, health, , notes, plan] = await Promise.all([
        getStoredLatest(tracked),
        keySource(userId, 'tiingo'),
        keySource(userId, 'alphavantage'),
        getProviderHealth(),
        restoreTiingoBudget(),
        barStatuses(tracked),
        tiingoCredentialsFor(userId).then((c) => c.plan, () => 'starter' as const),
    ]);
    const now = new Date();
    const symbols = tracked.map((symbol): SymbolDataStatus => {
        const l = latest[symbol];
        const note = notes[symbol];
        const failure = note?.failure ? { failure: note.failure } : {};
        if (!l) return { symbol, state: 'empty', requested: !!note?.requested, ...failure };
        const fresh = assessFreshness(l.date, now);
        return { symbol, state: fresh.stale ? 'stale' : 'ok', bars: l.count, lastDate: l.date, lastClose: l.close, fetchedAt: l.fetchedAt, ...failure };
    });
    const finnhub = (process.env.FINNHUB_API_KEYS || process.env.FINNHUB_API_KEY || process.env.NEXT_PUBLIC_FINNHUB_API_KEY || '').trim() ? 'server' : 'none';
    return {
        checkedAt: now.toISOString(),
        expected: assessFreshness(null, now).expected,
        symbols,
        health,
        tiingoUsage: getTiingoUsage(Date.now(), plan),
        keys: { tiingo, alphavantage, finnhub },
    };
}
