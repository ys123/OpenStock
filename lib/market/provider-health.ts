// When each market-data source last answered, and how many Tiingo requests the server has made, for the Profile
// "Market data" row (A4: fewer than 200 Tiingo requests a day and 40 an hour).
//
// R3: kept in memory for speed and written to `provider_events` so it survives a restart: every Tiingo request is a
// row (the request budget is rebuilt from them), Finnhub and Alpha Vantage marks at most once a minute per outcome.
// A failed write only logs a warning: it never holds up or fails a market-data request.

import { connectToDatabase } from '@/database/mongoose';
import { providerEventModel } from '@/database/models/provider-event.model';

export type DataProvider = 'tiingo' | 'finnhub' | 'alphavantage';

export type ProviderHealth = {
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    lastError: string | null;
};

const PROVIDERS: DataProvider[] = ['tiingo', 'finnhub', 'alphavantage'];
const THROTTLE_MS = 60_000;

const empty = (): ProviderHealth => ({ lastSuccessAt: null, lastFailureAt: null, lastError: null });
const health: Record<DataProvider, ProviderHealth> = { tiingo: empty(), finnhub: empty(), alphavantage: empty() };
const lastWritten = new Map<string, number>();

type Store = {
    insert(row: { provider: DataProvider; ok: boolean; error?: string; request: boolean; at: Date }): Promise<unknown>;
    latest(provider: DataProvider, ok: boolean): Promise<{ at: Date; error?: string } | null>;
    requestTimes(provider: DataProvider, since: Date): Promise<Date[]>;
};

const mongoStore: Store = {
    async insert(row) {
        const db = await connectToDatabase();
        return providerEventModel(db).create(row);
    },
    async latest(provider, ok) {
        const db = await connectToDatabase();
        // A background fill run's summary row (R18, job 'sync-bars') is not an answer from the source
        return providerEventModel(db).findOne({ provider, ok, job: { $exists: false } }, { at: 1, error: 1 }).sort({ at: -1 }).lean();
    },
    async requestTimes(provider, since) {
        const db = await connectToDatabase();
        const rows = await providerEventModel(db).find({ provider, request: true, at: { $gt: since } }, { at: 1 }).lean();
        return rows.map((r) => r.at);
    },
};

// No database configured (tests, a bare `next build`): memory only
let store: Store | null = process.env.MONGODB_URI ? mongoStore : null;

function persist(provider: DataProvider, ok: boolean, error: string | undefined, request: boolean, at: Date) {
    if (!store) return;
    if (!request) {
        const key = `${provider}:${ok}`;
        if (at.getTime() - (lastWritten.get(key) ?? 0) < THROTTLE_MS) return;
        lastWritten.set(key, at.getTime());
    }
    store.insert({ provider, ok, ...(error ? { error } : {}), request, at })
        .catch((e) => console.warn('[provider-health] write failed:', e instanceof Error ? e.message : e));
}

/** `request`: this mark is one Tiingo request against the budget. */
export function markSuccess(provider: DataProvider, opts: { request?: boolean; at?: Date } = {}) {
    const at = opts.at ?? new Date();
    health[provider].lastSuccessAt = at.toISOString();
    persist(provider, true, undefined, !!opts.request, at);
}

export function markFailure(provider: DataProvider, error: string, opts: { request?: boolean; at?: Date } = {}) {
    const at = opts.at ?? new Date();
    health[provider].lastFailureAt = at.toISOString();
    health[provider].lastError = error;
    persist(provider, false, error, !!opts.request, at);
}

const newer = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);

/** Memory merged with the stored rows: the newest success and failure per source, also from before a restart. */
export async function getProviderHealth(): Promise<Record<DataProvider, ProviderHealth>> {
    const out = { tiingo: { ...health.tiingo }, finnhub: { ...health.finnhub }, alphavantage: { ...health.alphavantage } };
    if (!store) return out;
    const s = store;
    await Promise.all(PROVIDERS.map(async (p) => {
        try {
            const [ok, bad] = await Promise.all([s.latest(p, true), s.latest(p, false)]);
            out[p].lastSuccessAt = newer(out[p].lastSuccessAt, ok ? new Date(ok.at).toISOString() : null);
            const storedFailure = bad ? new Date(bad.at).toISOString() : null;
            if (storedFailure && (!out[p].lastFailureAt || storedFailure > out[p].lastFailureAt!)) {
                out[p].lastFailureAt = storedFailure;
                out[p].lastError = bad?.error ?? out[p].lastError;
            }
        } catch (e) {
            console.warn('[provider-health] read failed:', e instanceof Error ? e.message : e);
        }
    }));
    return out;
}

/** Request times (ms) recorded in the last `windowMs`, to rebuild the Tiingo budget after a restart. */
export async function storedRequestTimes(provider: DataProvider, windowMs: number, now = Date.now()): Promise<number[]> {
    if (!store) return [];
    try {
        return (await store.requestTimes(provider, new Date(now - windowMs))).map((d) => new Date(d).getTime());
    } catch (e) {
        console.warn('[provider-health] read failed:', e instanceof Error ? e.message : e);
        return [];
    }
}

// Tests only
export function resetProviderHealth(next: Store | null = null) {
    for (const p of PROVIDERS) health[p] = empty();
    lastWritten.clear();
    store = next;
}
export type { Store as ProviderEventStore };
