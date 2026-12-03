import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    keys: { twelvedata: '', alphavantage: '' } as Record<string, string>,
    finnhubYield: null as number | null,
    price: 50 as number | null,
}));

vi.mock('@/lib/secrets/api-keys', () => ({ getApiKey: vi.fn(async (provider: string) => h.keys[provider] ?? '') }));
vi.mock('@/lib/actions/finnhub.actions', () => ({
    getStockMetrics: vi.fn(async () => h.finnhubYield),
    getQuote: vi.fn(async () => (h.price === null ? null : { c: h.price })),
}));

import {
    alphaVantageError,
    alphaVantageFinancials,
    alphaVantageTtmYield,
    formatCompactMoney,
    netMargin,
    twelveDataDividendYield,
    twelveDataError,
    twelveDataFinancials,
} from '@/lib/actions/fundamentals.helpers';
import { getDividendYield, getFinancials, resetFundamentalsCache } from '@/lib/actions/fundamentals.actions';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const TD_PLAN = { code: 403, message: '/statistics is available exclusively with pro or ultra or venture or enterprise plans.', status: 'error' };
const AV_PREMIUM = { Information: 'Thank you for using Alpha Vantage! This is a premium endpoint. You may subscribe to any of the premium plans' };
const AV_BURST = { Information: 'Please consider spreading out your free API requests more sparingly (1 request per second). You may subscribe to lift the free key rate limit (25 requests per day)' };
const AV_DAILY = { Information: 'We have detected your API key as XYZ and our standard API rate limit is 25 requests per day.' };

const TD_STATS = {
    meta: { symbol: 'AAPL', currency: 'USD' },
    statistics: { dividends_and_splits: { forward_annual_dividend_yield: 0.0031289383338403373, trailing_annual_dividend_yield: 0.0031 } },
};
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
const TD_INCOME = {
    meta: { symbol: 'AAPL', currency: 'USD', period: 'Annual' },
    income_statement: [
        { fiscal_date: '2025-09-30', sales: 416161000000, gross_profit: 195201000000, operating_income: 133050000000, net_income: 112010000000, eps_diluted: 7.46 },
        { fiscal_date: '2026-09-30', sales: 478834000000, gross_profit: 233602000000, operating_income: 158063000000, net_income: 132175000000, eps_diluted: 8.98 },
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

describe('provider error bodies', () => {
    it('reads Twelve Data errors sent with HTTP 200', () => {
        expect(twelveDataError(TD_STATS)).toBeNull();
        expect(twelveDataError(TD_PLAN)).toBe('plan');
        expect(twelveDataError({ code: 401, message: '**apikey** parameter is incorrect', status: 'error' })).toBe('invalid');
        expect(twelveDataError({ code: 429, message: 'You have run out of API credits for the current minute.', status: 'error' })).toBe('burst');
        expect(twelveDataError({ code: 429, message: 'You have run out of API credits for the day.', status: 'error' })).toBe('quota');
        expect(twelveDataError({ code: 404, message: 'symbol not found', status: 'error' })).toBe('no-data');
    });

    it('reads Alpha Vantage notes', () => {
        expect(alphaVantageError(AV_DIVIDENDS)).toBeNull();
        expect(alphaVantageError(AV_PREMIUM)).toBe('plan');
        expect(alphaVantageError(AV_BURST)).toBe('burst');
        expect(alphaVantageError(AV_DAILY)).toBe('quota');
        expect(alphaVantageError({ 'Error Message': 'the parameter apikey is invalid or missing.' })).toBe('invalid');
        expect(alphaVantageError({ 'Error Message': 'Invalid API call.' })).toBe('no-data');
    });
});

describe('dividend yield parsing', () => {
    it('turns Twelve Data fractions into percent, forward first', () => {
        expect(twelveDataDividendYield(TD_STATS)).toBeCloseTo(0.3129, 4);
        expect(twelveDataDividendYield({ statistics: { dividends_and_splits: { forward_annual_dividend_yield: null, trailing_annual_dividend_yield: 0.02 } } })).toBeCloseTo(2);
        expect(twelveDataDividendYield({ statistics: { dividends_and_splits: {} } })).toBeNull();
        expect(twelveDataDividendYield(TD_PLAN)).toBeNull();
    });

    it('sums the last 12 months of Alpha Vantage dividends over the price', () => {
        const now = new Date('2026-12-03T16:00:00Z');
        expect(alphaVantageTtmYield(AV_DIVIDENDS, 70.67, now)).toBeCloseTo((4 * 0.53 / 70.67) * 100, 6);
        expect(alphaVantageTtmYield(AV_DIVIDENDS, null, now)).toBeNull();
        expect(alphaVantageTtmYield(AV_DIVIDENDS, 0, now)).toBeNull();
        expect(alphaVantageTtmYield({ symbol: 'TSLA', data: [] }, 400, now)).toBeNull();
        expect(alphaVantageTtmYield({ data: [{ ex_dividend_date: '2019-01-01', amount: '0.1' }] }, 10, now)).toBe(0);
    });
});

describe('financials parsing', () => {
    it('keeps Twelve Data years newest first, with EPS', () => {
        const result = twelveDataFinancials(TD_INCOME)!;
        expect(result.source).toBe('twelvedata');
        expect(result.years.map((y) => y.fiscalDate)).toEqual(['2026-09-30', '2025-09-30']);
        expect(result.years[0]).toMatchObject({ revenue: 478834000000, netIncome: 132175000000, eps: 8.98 });
        expect(twelveDataFinancials(TD_PLAN)).toBeNull();
    });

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

describe('getDividendYield', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        await resetFundamentalsCache();
        h.keys = { twelvedata: '', alphavantage: '' };
        h.finnhubYield = null;
        h.price = 50;
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-03T16:00:00Z') });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("uses Finnhub's yield without touching the other providers", async () => {
        h.finnhubYield = 0.42;
        h.keys = { twelvedata: 'td-key-12345', alphavantage: 'av-key-12345' };
        await expect(getDividendYield('AAPL')).resolves.toEqual({ value: 0.42, source: 'finnhub' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('falls back to Twelve Data with the key in a header', async () => {
        h.keys.twelvedata = 'td-key-12345';
        fetchMock.mockResolvedValueOnce(json(TD_STATS));
        const result = await getDividendYield('aapl');
        expect(result?.source).toBe('twelvedata');
        expect(result?.value).toBeCloseTo(0.3129, 4);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://api.twelvedata.com/statistics?symbol=AAPL');
        expect(init.headers).toEqual({ Authorization: 'apikey td-key-12345' });
    });

    it("skips Twelve Data on a free plan and uses Alpha Vantage's dividends, then remembers both", async () => {
        h.keys = { twelvedata: 'td-key-12345', alphavantage: 'av-key-12345' };
        h.price = 70.67;
        fetchMock.mockImplementation(async (url: string) => (url.includes('twelvedata') ? json(TD_PLAN) : json(AV_DIVIDENDS)));
        const first = await getDividendYield('KO');
        expect(first?.source).toBe('alphavantage');
        expect(first?.value).toBeCloseTo((4 * 0.53 / 70.67) * 100, 6);
        expect(fetchMock.mock.calls[1][0]).toBe('https://www.alphavantage.co/query?function=DIVIDENDS&symbol=KO&apikey=av-key-12345');

        await getDividendYield('KO');
        expect(fetchMock).toHaveBeenCalledTimes(2); // the plan error and the dividends are both cached
    });

    it('shows nothing when no source has a yield, and never asks for non-US symbols', async () => {
        await expect(getDividendYield('SCHD')).resolves.toBeNull();
        h.keys.alphavantage = 'av-key-12345';
        await expect(getDividendYield('VOD.L')).resolves.toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('retries soon after an Alpha Vantage burst limit, not a day later', async () => {
        h.keys.alphavantage = 'av-key-12345';
        fetchMock.mockResolvedValueOnce(json(AV_BURST)).mockResolvedValueOnce(json(AV_DIVIDENDS));
        await expect(getDividendYield('KO')).resolves.toBeNull();
        vi.setSystemTime(new Date('2026-12-03T16:02:00Z'));
        await expect(getDividendYield('KO')).resolves.toMatchObject({ source: 'alphavantage' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

describe('getFinancials', () => {
    beforeEach(async () => {
        await resetFundamentalsCache();
        h.keys = { twelvedata: '', alphavantage: '' };
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (url.includes('twelvedata')) return json({ ...TD_PLAN, message: '/income_statement is available exclusively with pro plans' });
            return json(AV_INCOME);
        }));
    });

    afterEach(() => vi.unstubAllGlobals());

    it('returns nothing without a key', async () => {
        await expect(getFinancials('KO')).resolves.toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('prefers Twelve Data and falls back to Alpha Vantage', async () => {
        h.keys = { twelvedata: 'td-key-12345', alphavantage: 'av-key-12345' };
        const result = await getFinancials('KO');
        expect(result?.source).toBe('alphavantage');
        expect(result?.years[0].revenue).toBe(47941000000);
    });
});
