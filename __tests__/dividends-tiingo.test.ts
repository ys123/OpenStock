import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tiingoCalls: 0 }));
vi.mock('@/lib/actions/finnhub.actions', () => ({ getQuote: vi.fn(async () => ({ c: 28 })) }));
vi.mock('@/lib/actions/fundamentals.actions', () => ({ getBusinessQuantDividends: vi.fn(async () => null) }));
vi.mock('@/lib/market/tiingo', () => ({
    getTiingoDividends: vi.fn(async () => {
        h.tiingoCalls++;
        return { price: 27.5, payouts: [{ exDate: '2026-09-24', payDate: null, amount: 0.26 }, { exDate: '2026-06-24', payDate: null, amount: 0.25 }] };
    }),
}));

import { getDividendSnapshots, getDividendSummary } from '@/lib/actions/dividends.actions';

describe('dividends when Yahoo is unreachable', () => {
    it('falls back to Tiingo for the card and the watchlist', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
        const summary = await getDividendSummary('SCHD');
        expect(summary?.source).toBe('tiingo');
        expect(summary?.price).toBe(28);
        expect(summary?.payouts[0]).toEqual({ exDate: '2026-09-24', payDate: null, amount: 0.26 });
        const snapshots = await getDividendSnapshots(['SCHD', 'TADAWUL:2222']);
        expect(Object.keys(snapshots)).toEqual(['SCHD']);
        expect(h.tiingoCalls).toBe(2);
        vi.unstubAllGlobals();
    });
});
