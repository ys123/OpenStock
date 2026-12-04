import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ keys: { alphavantage: '' } as Record<string, string> }));

vi.mock('@/lib/secrets/api-keys', () => ({ getApiKey: vi.fn(async (provider: string) => h.keys[provider] ?? '') }));
vi.mock('@/lib/actions/finnhub.actions', () => ({ getStockMetrics: vi.fn(async () => null), getQuote: vi.fn(async () => null) }));

import { alphaVantageEtfProfile, isOptionHolding, titleCase } from '@/lib/actions/fundamentals.helpers';
import { getEtfProfile, resetFundamentalsCache } from '@/lib/actions/fundamentals.actions';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

// Trimmed from a real ETF_PROFILE answer for QQQI (2026-12-04)
const QQQI = {
    net_assets: '14800000000',
    net_expense_ratio: '0.0068',
    portfolio_turnover: 'n/a',
    dividend_yield: '-0.0005',
    inception_date: '2024-01-29',
    last_updated: '2026-12-04 00:01 UTC',
    leveraged: 'NO',
    sectors: [
        { sector: 'INFORMATION TECHNOLOGY', weight: '0.521' },
        { sector: 'COMMUNICATION SERVICES', weight: '0.151' },
        { sector: 'REAL ESTATE', weight: '0.00' },
    ],
    holdings: [
        { symbol: 'MSFT', description: 'MICROSOFT CORP', weight: '0.0636' },
        { symbol: 'AAPL', description: 'APPLE INC', weight: '0.0867' },
        { symbol: 'PLTR', description: 'n/a', weight: '0.0168' },
        { symbol: 'FXFXX', description: 'FIRST AMERICAN TREASURY OBLIGS X', weight: '0.0163' },
        { symbol: 'n/a', description: 'CASH OFFSET', weight: '0.011' },
        { symbol: 'n/a', description: 'FERROVIAL NV', weight: '0.002' },
        { symbol: 'n/a', description: 'OTHER ASSETS AND LIABILITIES', weight: '0.0034' },
        { symbol: 'n/a', description: 'US DOLLARS', weight: '-0.0035' },
        { symbol: 'n/a', description: 'NDX US 12/18/26 C29625', weight: '-0.0051' },
        { symbol: 'n/a', description: 'NDX US 12/18/26 C29000', weight: '-0.0085' },
    ],
};

describe('ETF_PROFILE parsing', () => {
    it('reads facts in percent and splits holdings, option legs and cash', () => {
        const profile = alphaVantageEtfProfile(QQQI)!;
        expect(profile.netAssets).toBe(14_800_000_000);
        expect(profile.expenseRatio).toBeCloseTo(0.68, 6);
        expect(profile.turnover).toBeNull();
        expect(profile.inceptionDate).toBe('2024-01-29');
        expect(profile.asOf).toBe('2026-12-04');
        expect(profile.leveraged).toBe(false);

        expect(profile.holdings.map((x) => x.symbol)).toEqual(['AAPL', 'MSFT', 'PLTR', null]);
        expect(profile.holdings[0]).toEqual({ symbol: 'AAPL', name: 'Apple Inc', weight: expect.closeTo(8.67, 6) });
        expect(profile.holdings[2].name).toBe('PLTR'); // no description: the ticker stands in
        expect(profile.holdings[3].name).toBe('Ferrovial Nv');

        expect(profile.options.map((x) => x.name)).toEqual(['NDX US 12/18/26 C29000', 'NDX US 12/18/26 C29625']);
        expect(profile.options[0].weight).toBeCloseTo(-0.85, 6);
        expect(profile.cash).toHaveLength(4);
        expect(profile.cash.reduce((sum, x) => sum + x.weight, 0)).toBeCloseTo(2.72, 6);

        expect(profile.sectors).toEqual([
            { name: 'Information Technology', weight: expect.closeTo(52.1, 6) },
            { name: 'Communication Services', weight: expect.closeTo(15.1, 6) },
        ]);
    });

    it('treats the empty answer for a stock as no data', () => {
        expect(alphaVantageEtfProfile({})).toBeNull();
        expect(alphaVantageEtfProfile(null)).toBeNull();
    });

    it('recognises option legs by expiry and strike', () => {
        expect(isOptionHolding('NDX US 12/18/26 C29625')).toBe(true);
        expect(isOptionHolding('SPX 01/16/2026 P5800')).toBe(true);
        expect(isOptionHolding('NASDAQ 100 INDEX')).toBe(false);
        expect(titleCase('CONSUMER DISCRETIONARY')).toBe('Consumer Discretionary');
    });
});

describe('getEtfProfile', () => {
    beforeEach(async () => {
        await resetFundamentalsCache();
        h.keys = { alphavantage: '' };
        vi.stubGlobal('fetch', vi.fn(async (url: string) => json(url.includes('symbol=MSFT') ? {} : QQQI)));
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('needs an Alpha Vantage key', async () => {
        await expect(getEtfProfile('QQQI')).resolves.toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('asks once a week per fund, and remembers a non-ETF answer as long', async () => {
        h.keys = { alphavantage: 'av-key-12345' };
        vi.useFakeTimers({ toFake: ['Date'] });
        await expect(getEtfProfile('qqqi')).resolves.toMatchObject({ netAssets: 14_800_000_000 });
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://www.alphavantage.co/query?function=ETF_PROFILE&symbol=QQQI&apikey=av-key-12345');
        await expect(getEtfProfile('MSFT')).resolves.toBeNull();

        vi.setSystemTime(Date.now() + 6 * 24 * 3600_000);
        await getEtfProfile('QQQI');
        await getEtfProfile('MSFT');
        expect(fetch).toHaveBeenCalledTimes(2);

        vi.setSystemTime(Date.now() + 2 * 24 * 3600_000);
        await getEtfProfile('QQQI');
        expect(fetch).toHaveBeenCalledTimes(3);
    });
});
