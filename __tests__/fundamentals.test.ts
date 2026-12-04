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
    businessQuantError,
    businessQuantFinancials,
    businessQuantTtmYield,
    formatCompactMoney,
    netMargin,
    twelveDataDividendYield,
    twelveDataError,
    twelveDataFinancials,
} from '@/lib/actions/fundamentals.helpers';
import { getDividendYield, getFinancials, resetFundamentalsCache } from '@/lib/actions/fundamentals.actions';
import { resetTiingoState } from '@/lib/market/tiingo';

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

// Recorded from a free Business Quant account on 2026-12-04 (trimmed)
const BQ_DIVIDENDS = {
    metadata: {
        cik: 21344, ticker: 'KO', id_series: null, divyield: 2.2355794148110544, lastdividend: '2026-10-01', nextdividend: '2026-12-15',
        ttmdividend: 2.1, mode: 'dps', plan_limit: { plan: 'Free', rule: 'latest_365_days', applied: true },
    },
    data: [{ dividend: 0.53, ex_date: '2026-12-01', payment_date: '2026-12-15' }],
};
const bqLine = (slug: string, values: [string, number][], itemtype = 'lineitem') => ({
    metadata: { slug: `${slug}-annual`, itemtype },
    values: values.map(([date, raw]) => ({ date, normalizedDate: date, periodType: 'Annual', reportedValue: { raw, fmt: '' } })),
});
const BQ_INCOME = {
    metadata: { ticker: 'KO', currency: 'USD', statement: 'Income Statement', frequency: 'Annual', plan_limit: { plan: 'Free', rule: 'latest_2_years', applied: true } },
    data: {
        'Revenue & cost': { metadata: {}, sections: {
            'Revenue (Annual)': bqLine('revenue', [['2025-12-31', 47941000000], ['2024-12-31', 47061000000]]),
            'Gross Profit (Annual)': bqLine('gross-profit', [['2025-12-31', 29544000000], ['2024-12-31', 28737000000]], 'subtotal'),
        } },
        'Operating items': { metadata: {}, sections: {
            'Operating Income (Annual)': bqLine('operating-income', [['2025-12-31', 13762000000], ['2024-12-31', 9992000000]], 'subtotal'),
        } },
        'Net income details': { metadata: {}, sections: {
            'Consolidated Net Income (Annual)': bqLine('consolidated-net-income', [['2025-12-31', 13137000000], ['2024-12-31', 10649000000]]),
            'Net Income towards Common Stockholders (Annual)': bqLine('net-income-towards-common-stockholders', [['2025-12-31', 13107000000], ['2024-12-31', 10631000000]]),
        } },
        'Additional items': { metadata: {}, sections: {
            'EPS (Basic) (Annual)': bqLine('eps-basic', [['2025-12-31', 3.046014408552173]]),
            'EPS (Diluted) (Annual)': bqLine('eps-diluted', [['2025-12-31', 3.038952005564572], ['2024-12-31', 2.4608796296296296]]),
        } },
    },
};
// What the free plan answers for a Pro endpoint: HTTP 200 with VOO's data, whatever was asked
const BQ_SAMPLE = { metadata: { ticker: 'VOO', preview: { is_sample: true, reason: 'plan_required', sample: 'VOO', requested: 'SCHD' } }, data: [] };
const BQ_PLAN = { metadata: {}, error: { status: 403, code: 'plan_required', message: 'Requires Max', current_plan: 'Free', required_plans: ['Max'] } };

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

describe('Business Quant errors', () => {
    it('reads error codes, statuses and plan samples', () => {
        expect(businessQuantError(BQ_DIVIDENDS)).toBeNull();
        expect(businessQuantError(BQ_INCOME)).toBeNull();
        expect(businessQuantError(BQ_SAMPLE)).toBe('plan');
        expect(businessQuantError(BQ_PLAN, 403)).toBe('plan');
        expect(businessQuantError({ error: { code: 'invalid_api_key', message: 'bad' } }, 401)).toBe('invalid');
        expect(businessQuantError({ error: { code: 'key_revoked', message: '' } }, 403)).toBe('invalid');
        expect(businessQuantError({ error: { code: 'rate_limited', message: 'Daily limit reached' } }, 429)).toBe('quota');
        expect(businessQuantError({ error: { code: 'unknown_identifier', message: '' } }, 404)).toBe('no-data');
        expect(businessQuantError(null, 502)).toBe('other');
        expect(businessQuantError({ detail: [] }, 422)).toBe('no-data');
    });
});

describe('dividend yield parsing', () => {
    it("divides Business Quant's TTM dividend by the price, else trusts its percent yield", () => {
        expect(businessQuantTtmYield(BQ_DIVIDENDS, 70)).toBeCloseTo(3, 6);
        expect(businessQuantTtmYield(BQ_DIVIDENDS, null)).toBeCloseTo(2.2356, 4);
        expect(businessQuantTtmYield({ metadata: { ttmdividend: 0, divyield: 0 }, data: [] }, 400)).toBe(0);
        expect(businessQuantTtmYield({ metadata: { ttmdividend: null, divyield: null } }, null)).toBeNull();
        expect(businessQuantTtmYield(BQ_PLAN, 50)).toBeNull();
    });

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

    it('finds Business Quant lines by slug, net income to common holders and diluted EPS', () => {
        const result = businessQuantFinancials(BQ_INCOME)!;
        expect(result.source).toBe('businessquant');
        expect(result.years.map((y) => y.fiscalDate)).toEqual(['2025-12-31', '2024-12-31']);
        expect(result.years[0]).toEqual({
            fiscalDate: '2025-12-31', revenue: 47941000000, grossProfit: 29544000000, operatingIncome: 13762000000, netIncome: 13107000000, eps: 3.038952005564572,
        });
        expect(businessQuantFinancials(BQ_PLAN)).toBeNull();
        expect(businessQuantFinancials({ metadata: {}, data: {} })).toBeNull();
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
        await resetTiingoState();
        h.keys = { twelvedata: '', businessquant: '', alphavantage: '' };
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

    it('uses Business Quant before Alpha Vantage, with the key in a header', async () => {
        h.keys = { twelvedata: 'td-key-12345', businessquant: 'bq-key-12345', alphavantage: 'av-key-12345' };
        h.price = 70;
        fetchMock.mockImplementation(async (url: string) => (url.includes('twelvedata') ? json(TD_PLAN) : json(BQ_DIVIDENDS)));
        await expect(getDividendYield('ko')).resolves.toMatchObject({ source: 'businessquant' });
        const [url, init] = fetchMock.mock.calls[1];
        expect(url).toBe('https://data.businessquant.com/dividends?ticker=KO');
        expect(init.headers).toEqual({ 'X-API-Key': 'bq-key-12345' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('uses Tiingo\'s daily dividends before Alpha Vantage, with the key in a header', async () => {
        h.keys = { tiingo: 'ti-key-12345', alphavantage: 'av-key-12345' };
        const day = (date: string, close: number, divCash = 0) => ({ date: `${date}T00:00:00.000Z`, open: close, close, divCash });
        fetchMock.mockImplementation(async () => json([day('2026-03-13', 60, 0.51), day('2026-06-13', 61, 0.51), day('2026-09-12', 62, 0.52), day('2026-11-28', 63, 0.52), day('2026-12-02', 64)]));
        const result = await getDividendYield('KO');
        expect(result?.source).toBe('tiingo');
        expect(result?.value).toBeCloseTo((2.06 / 64) * 100, 6);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://api.tiingo.com/tiingo/daily/KO/prices?startDate=2025-10-29');
        expect(init.headers).toMatchObject({ Authorization: 'Token ti-key-12345' });
    });

    it('moves on to Alpha Vantage when Business Quant refuses the key', async () => {
        h.keys = { twelvedata: '', businessquant: 'bq-key-12345', alphavantage: 'av-key-12345' };
        fetchMock.mockImplementation(async (url: string) => (url.includes('businessquant')
            ? json({ error: { code: 'invalid_api_key', message: 'Invalid API key' } }, 401)
            : json(AV_DIVIDENDS)));
        await expect(getDividendYield('KO')).resolves.toMatchObject({ source: 'alphavantage' });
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
        h.keys = { twelvedata: '', businessquant: '', alphavantage: '' };
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (url.includes('twelvedata')) return json({ ...TD_PLAN, message: '/income_statement is available exclusively with pro plans' });
            if (url.includes('businessquant')) return json(BQ_INCOME);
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

    it("takes Business Quant's two free years only when Alpha Vantage has nothing", async () => {
        h.keys = { twelvedata: '', businessquant: 'bq-key-12345', alphavantage: 'av-key-12345' };
        await expect(getFinancials('KO')).resolves.toMatchObject({ source: 'alphavantage' });
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe('https://data.businessquant.com/statements?ticker=KO&statement=IS&frequency=Annual&period=5y');

        await resetFundamentalsCache();
        h.keys = { twelvedata: '', businessquant: 'bq-key-12345', alphavantage: '' };
        const result = await getFinancials('KO');
        expect(result?.source).toBe('businessquant');
        expect(result?.years).toHaveLength(2);
        expect(result?.years[0].eps).toBeCloseTo(3.039, 3);
    });
});
