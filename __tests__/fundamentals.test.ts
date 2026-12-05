import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ keys: { alphavantage: '' } as Record<string, string> }));

vi.mock('@/lib/secrets/api-keys', () => ({ getApiKey: vi.fn(async (provider: string) => h.keys[provider] ?? '') }));

import { alphaVantageError, alphaVantageFinancials, formatCompactMoney, netMargin } from '@/lib/actions/fundamentals.helpers';
import { getFinancials, resetFundamentalsCache } from '@/lib/actions/fundamentals.actions';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const AV_PREMIUM = { Information: 'Thank you for using Alpha Vantage! This is a premium endpoint. You may subscribe to any of the premium plans' };
const AV_BURST = { Information: 'Please consider spreading out your free API requests more sparingly (1 request per second). You may subscribe to lift the free key rate limit (25 requests per day)' };
const AV_DAILY = { Information: 'We have detected your API key as XYZ and our standard API rate limit is 25 requests per day.' };

const AV_DIVIDENDS = {
    symbol: 'KO',
    data: [
        { ex_dividend_date: '2027-03-13', amount: '0.55' }, // declared, not yet ex-dividend
        { ex_dividend_date: '2026-12-01', amount: '0.53' },
        { ex_dividend_date: '2026-09-15', amount: '0.53' },
        { ex_dividend_date: '2026-06-15', amount: '0.53' },
        { ex_dividend_date: '2026-03-13', amount: '0.53' },
        { ex_dividend_date: '2025-12-01', amount: '0.51' }, // more than a year before 2026-12-03
    ],
};
const avYear = (date: string, revenue: string) => ({
    fiscalDateEnding: date, reportedCurrency: 'USD', totalRevenue: revenue, grossProfit: '29544000000',
    operatingIncome: '13762000000', netIncome: '13107000000',
});
const AV_INCOME = {
    symbol: 'KO',
    annualReports: [avYear('2025-12-31', '47941000000'), avYear('2024-12-31', '47061000000'), avYear('2023-12-31', '45754000000'),
        avYear('2022-12-31', '43004000000'), avYear('2021-12-31', 'None')],
};

describe('Alpha Vantage error bodies', () => {
    it('reads Alpha Vantage notes', () => {
        expect(alphaVantageError(AV_DIVIDENDS)).toBeNull();
        expect(alphaVantageError(AV_PREMIUM)).toBe('plan');
        expect(alphaVantageError(AV_BURST)).toBe('burst');
        expect(alphaVantageError(AV_DAILY)).toBe('quota');
        expect(alphaVantageError({ 'Error Message': 'the parameter apikey is invalid or missing.' })).toBe('invalid');
        expect(alphaVantageError({ 'Error Message': 'Invalid API call.' })).toBe('no-data');
    });
});

describe('financials parsing', () => {
    it('parses Alpha Vantage strings, keeps four years and drops empty ones', () => {
        const result = alphaVantageFinancials(AV_INCOME)!;
        expect(result.source).toBe('alphavantage');
        expect(result.currency).toBe('USD');
        expect(result.years).toHaveLength(4);
        expect(result.years[0]).toEqual({
            fiscalDate: '2025-12-31', revenue: 47941000000, grossProfit: 29544000000, operatingIncome: 13762000000, netIncome: 13107000000, eps: null,
        });
        expect(alphaVantageFinancials({ annualReports: [] })).toBeNull();
        expect(alphaVantageFinancials(AV_PREMIUM)).toBeNull();
    });

    it('formats money compactly and computes the net margin', () => {
        expect(formatCompactMoney(478834000000, 'USD')).toBe('$478.83B');
        expect(formatCompactMoney(null, 'USD')).toBe('—');
        expect(netMargin({ fiscalDate: '2026-09-30', revenue: 200, grossProfit: null, operatingIncome: null, netIncome: 50, eps: null })).toBe(25);
        expect(netMargin({ fiscalDate: '2026-09-30', revenue: 0, grossProfit: null, operatingIncome: null, netIncome: 50, eps: null })).toBeNull();
    });
});

describe('getFinancials', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        await resetFundamentalsCache();
        h.keys = { alphavantage: '' };
        fetchMock = vi.fn(async () => json(AV_INCOME));
        vi.stubGlobal('fetch', fetchMock);
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-03T16:00:00Z') });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('returns nothing without a key, and never asks for non-US symbols', async () => {
        await expect(getFinancials('KO')).resolves.toBeNull();
        h.keys.alphavantage = 'av-key-12345';
        await expect(getFinancials('2222.SR')).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reads the annual income statement from Alpha Vantage and caches it', async () => {
        h.keys.alphavantage = 'av-key-12345';
        const result = await getFinancials('KO');
        expect(result?.source).toBe('alphavantage');
        expect(result?.years[0].revenue).toBe(47941000000);
        await getFinancials('KO');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0][0])).toBe('https://www.alphavantage.co/query?function=INCOME_STATEMENT&symbol=KO&apikey=av-key-12345');
    });

    it('retries soon after an Alpha Vantage burst limit, not a day later', async () => {
        h.keys.alphavantage = 'av-key-12345';
        fetchMock.mockResolvedValueOnce(json(AV_BURST)).mockResolvedValueOnce(json(AV_INCOME));
        await expect(getFinancials('KO')).resolves.toBeNull();
        vi.setSystemTime(new Date('2026-12-03T16:02:00Z'));
        await expect(getFinancials('KO')).resolves.toMatchObject({ source: 'alphavantage' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
