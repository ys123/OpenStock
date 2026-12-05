import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/secrets/api-keys', () => ({ getApiKey: vi.fn(async (provider: string) => (provider === 'tiingo' ? 'tiingo-key-1234' : '')) }));

import { getProviderHealth, markFailure, markSuccess, resetProviderHealth, type ProviderEventStore } from '@/lib/market/provider-health';
import { getTiingoUsage, getUnstoredDailyBars, resetTiingoState } from '@/lib/market/tiingo';

type Row = Parameters<ProviderEventStore['insert']>[0];
const NOW = new Date('2026-12-04T18:00:00Z');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const EOD = [{ date: '2026-12-03T00:00:00.000Z', open: 54.5, high: 56, low: 54, close: 55, adjClose: 55, divCash: 0, splitFactor: 1 }];

function memoryStore(rows: Row[] = []): ProviderEventStore & { rows: Row[] } {
    return {
        rows,
        async insert(row) { rows.push(row); },
        async latest(provider, ok) {
            const hits = rows.filter((r) => r.provider === provider && r.ok === ok).sort((a, b) => b.at.getTime() - a.at.getTime());
            return hits[0] ? { at: hits[0].at, error: hits[0].error } : null;
        },
        async requestTimes(provider, since) {
            return rows.filter((r) => r.provider === provider && r.request && r.at > since).map((r) => r.at);
        },
    };
}

const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('provider_events (R3, B4)', () => {
    beforeEach(async () => {
        await resetTiingoState();
        vi.stubGlobal('fetch', vi.fn(async () => json(EOD)));
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
    });
    afterEach(() => {
        resetProviderHealth(null);
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('rebuilds the Tiingo budget from the last 24 hours after a restart', async () => {
        const rows: Row[] = [
            ...Array.from({ length: 40 }, (_, i): Row => ({ provider: 'tiingo', ok: true, request: true, at: ago(60_000 * (i + 1)) })),
            ...Array.from({ length: 10 }, (_, i): Row => ({ provider: 'tiingo', ok: true, request: true, at: ago(3 * 3600_000 + i) })),
            { provider: 'tiingo', ok: true, request: true, at: ago(25 * 3600_000) }, // outside the day
            { provider: 'finnhub', ok: true, request: false, at: ago(60_000) }, // not a Tiingo request
        ];
        resetProviderHealth(memoryStore(rows));
        await expect(getUnstoredDailyBars('SCHD')).resolves.toBeNull(); // hourly budget already spent
        expect(fetch).not.toHaveBeenCalled();
        expect(getTiingoUsage()).toMatchObject({ hour: 40, day: 50 });
    });

    it('stores each Tiingo request at the time its budget was taken', async () => {
        const store = memoryStore();
        resetProviderHealth(store);
        await getUnstoredDailyBars('SCHD');
        await vi.waitFor(() => expect(store.rows).toHaveLength(1));
        expect(store.rows[0]).toMatchObject({ provider: 'tiingo', ok: true, request: true, at: NOW });
        // A restart sees the same one request
        await resetTiingoState();
        await getUnstoredDailyBars('JEPQ');
        expect(getTiingoUsage()).toMatchObject({ hour: 2, day: 2 });
    });

    it('a failing write only warns and never blocks the request', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const broken: ProviderEventStore = {
            insert: async () => { throw new Error('db down'); },
            latest: async () => { throw new Error('db down'); },
            requestTimes: async () => { throw new Error('db down'); },
        };
        resetProviderHealth(broken);
        const bars = await getUnstoredDailyBars('SCHD');
        expect(bars?.at(-1)?.close).toBe(55);
        const health = await getProviderHealth();
        expect(health.tiingo.lastSuccessAt).toBe(NOW.toISOString());
        await vi.waitFor(() => expect(warn).toHaveBeenCalledWith('[provider-health] write failed:', 'db down'));
    });

    it('reads the latest success and failure from before a restart', async () => {
        const rows: Row[] = [
            { provider: 'finnhub', ok: true, request: false, at: ago(3600_000) },
            { provider: 'finnhub', ok: false, error: 'quota', request: false, at: ago(7200_000) },
            { provider: 'alphavantage', ok: false, error: 'invalid', request: false, at: ago(60_000) },
        ];
        resetProviderHealth(memoryStore(rows));
        const health = await getProviderHealth();
        expect(health.finnhub).toEqual({ lastSuccessAt: ago(3600_000).toISOString(), lastFailureAt: ago(7200_000).toISOString(), lastError: 'quota' });
        expect(health.alphavantage.lastError).toBe('invalid');
        expect(health.tiingo).toEqual({ lastSuccessAt: null, lastFailureAt: null, lastError: null });
        // A newer mark in memory wins
        markFailure('finnhub', 'unreachable');
        expect((await getProviderHealth()).finnhub).toMatchObject({ lastFailureAt: NOW.toISOString(), lastError: 'unreachable' });
    });

    it('writes non-request marks at most once a minute per outcome', async () => {
        const store = memoryStore();
        resetProviderHealth(store);
        markSuccess('finnhub');
        markSuccess('finnhub');
        markFailure('finnhub', 'quota');
        vi.setSystemTime(new Date(NOW.getTime() + 61_000));
        markSuccess('finnhub');
        await vi.waitFor(() => expect(store.rows).toHaveLength(3));
    });
});
