import { describe, expect, it, vi } from 'vitest';

// Stored bars for SCHD (tracked); AAPL is not tracked and goes to Tiingo's five-year dividend request
const h = vi.hoisted(() => ({ tiingoCalls: 0 }));
const bar = (date: string, close: number, divCash = 0) => ({ date, open: close, high: close, low: close, close, adjClose: close, divCash, splitFactor: 1, source: 'tiingo', fetchedAt: '' });
vi.mock('@/lib/market/daily-bars', () => ({
    daysAgo: () => '2021-12-01',
    getDailyBarsResult: vi.fn(async (symbol: string) => symbol === 'SCHD'
        ? { stored: true, bars: [bar('2026-06-24', 27, 0.25), bar('2026-09-24', 27.2, 0.26), bar('2026-12-03', 27.5)], freshness: { stale: false } }
        : null),
}));
vi.mock('@/lib/market/tiingo', () => ({
    getTiingoDividends: vi.fn(async () => {
        h.tiingoCalls++;
        return { price: 280, payouts: [{ exDate: '2026-11-10', payDate: null, amount: 0.26 }] };
    }),
}));

import { getDividendSnapshots, getDividendSummary } from '@/lib/actions/dividends.actions';

describe('dividends from Tiingo', () => {
    it('reads a tracked symbol from the stored bars, priced at the last complete close', async () => {
        const summary = await getDividendSummary('SCHD');
        expect(summary?.source).toBe('tiingo');
        expect(summary?.price).toBe(27.5);
        expect(summary?.payouts[0]).toEqual({ exDate: '2026-09-24', payDate: null, amount: 0.26 });
        expect(h.tiingoCalls).toBe(0);
    });

    it('asks Tiingo for an untracked symbol on the stock page, but not for watchlist rows', async () => {
        await expect(getDividendSummary('AAPL')).resolves.toMatchObject({ price: 280 });
        expect(h.tiingoCalls).toBe(1);
        const snapshots = await getDividendSnapshots(['SCHD', 'AAPL', 'TADAWUL:2222']);
        expect(Object.keys(snapshots)).toEqual(['SCHD']);
        expect(h.tiingoCalls).toBe(1);
    });
});
