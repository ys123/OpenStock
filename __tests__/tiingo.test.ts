import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ key: 'tiingo-key-1234' }));
vi.mock('@/lib/secrets/api-keys', () => ({ getApiKey: vi.fn(async (provider: string) => (provider === 'tiingo' ? h.key : '')) }));

import {
    barsFromTiingo,
    payoutsFromTiingo,
    quoteFromTiingoIex,
    quotesFromTiingoIex,
    tiingoError,
    tiingoTicker,
    tiingoTtmYield,
} from '@/lib/tiingo';
import { getTiingoDailyBars, getTiingoDividends, getTiingoDividendYield, getTiingoQuotes, resetTiingoState } from '@/lib/market/tiingo';
import { getDailyBarsWithSource } from '@/lib/market/daily-bars';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const NOW = new Date('2026-12-04T18:00:00Z');
const row = (date: string, close: number, divCash = 0) => ({
    date: `${date}T00:00:00.000Z`, open: close - 0.5, high: close + 1, low: close - 1, close, adjClose: close, divCash, splitFactor: 1,
});
const EOD = [
    row('2025-11-20', 50, 0.4), // more than a year ago: not in the TTM
    row('2026-02-20', 51, 0.4),
    row('2026-05-20', 52, 0.4),
    row('2026-08-20', 53, 0.4),
    row('2026-11-20', 54, 0.5),
    row('2026-12-03', 55),
];

describe('tiingo parsers', () => {
    it('maps our symbols to Tiingo tickers', () => {
        expect(tiingoTicker('schd')).toBe('SCHD');
        expect(tiingoTicker('BRK.B')).toBe('BRK-B');
        expect(tiingoTicker('TADAWUL:2222')).toBeNull();
        expect(tiingoTicker('BINANCE:BTCUSDT')).toBeNull();
    });

    it('reads daily bars oldest first with exchange dates', () => {
        const bars = barsFromTiingo([EOD[5], EOD[4], { date: 'bad', open: 1, close: 1 }, { ...EOD[3], open: 0 }]);
        expect(bars).toEqual([{ date: '2026-11-20', open: 53.5, close: 54 }, { date: '2026-12-03', open: 54.5, close: 55 }]);
        expect(barsFromTiingo({ detail: 'Not found.' })).toBeNull();
    });

    it('lists cash distributions newest first', () => {
        const payouts = payoutsFromTiingo(EOD);
        expect(payouts?.[0]).toEqual({ exDate: '2026-11-20', payDate: null, amount: 0.5 });
        expect(payouts).toHaveLength(5);
    });

    it('works out the trailing twelve-month yield over the last close', () => {
        // 0.4 + 0.4 + 0.4 + 0.5 = 1.7 over 55
        expect(tiingoTtmYield(EOD, NOW)).toBeCloseTo((1.7 / 55) * 100, 6);
        expect(tiingoTtmYield([], NOW)).toBeNull();
        expect(tiingoTtmYield([row('2026-12-03', 20)], NOW)).toBe(0);
    });

    it('turns an IEX row into the Finnhub quote shape', () => {
        const q = quoteFromTiingoIex({ ticker: 'SCHD', tngoLast: 27.5, last: null, prevClose: 27, open: 27.1, high: 27.6, low: 27, timestamp: '2026-12-04T15:00:00+00:00' });
        expect(q).toMatchObject({ c: 27.5, pc: 27, o: 27.1, h: 27.6, l: 27, t: Date.parse('2026-12-04T15:00:00Z') / 1000 });
        expect(q!.d).toBeCloseTo(0.5);
        expect(q!.dp).toBeCloseTo((0.5 / 27) * 100);
        expect(quoteFromTiingoIex({ ticker: 'X', tngoLast: null, last: null })).toBeNull();
        expect(quotesFromTiingoIex([{ ticker: 'BRK-B', tngoLast: 500, prevClose: 490 }], ['BRK.B'])).toHaveProperty('BRK.B');
    });

    it('classifies errors', () => {
        expect(tiingoError(200, [])).toBeNull();
        expect(tiingoError(401, { detail: 'Invalid token.' })).toBe('invalid');
        expect(tiingoError(429, {})).toBe('quota');
        expect(tiingoError(200, { detail: 'Error: You have run over your hourly request allocation. Your limit resets...' })).toBe('quota');
        expect(tiingoError(404, { detail: 'Error: Ticker \'ZZZZ\' not found' })).toBe('no-data');
        expect(tiingoError(502, null)).toBe('other');
    });
});

describe('tiingo requests', () => {
    beforeEach(async () => {
        h.key = 'tiingo-key-1234';
        await resetTiingoState();
        vi.stubGlobal('fetch', vi.fn());
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('sends the key in the Authorization header, never in the URL, and shares one request per symbol', async () => {
        const fetchMock = vi.mocked(fetch);
        fetchMock.mockImplementation(async () => json(EOD));
        const [bars, yieldPct] = await Promise.all([getTiingoDailyBars('SCHD'), getTiingoDividendYield('schd')]);
        expect(bars?.at(-1)).toEqual({ date: '2026-12-03', open: 54.5, close: 55 });
        expect(yieldPct).toBeCloseTo((1.7 / 55) * 100, 6);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://api.tiingo.com/tiingo/daily/SCHD/prices?startDate=2025-10-30');
        expect(url).not.toContain('tiingo-key-1234');
        expect((init.headers as Record<string, string>).Authorization).toBe('Token tiingo-key-1234');
    });

    it('does nothing without a key', async () => {
        h.key = '';
        await expect(getTiingoDailyBars('SCHD')).resolves.toBeNull();
        await expect(getTiingoQuotes(['SCHD'])).resolves.toEqual({});
        expect(fetch).not.toHaveBeenCalled();
    });

    it('asks for all missing quotes in one IEX request', async () => {
        const fetchMock = vi.mocked(fetch);
        fetchMock.mockImplementation(async () => json([
            { ticker: 'SCHD', tngoLast: 27.5, prevClose: 27 },
            { ticker: 'JEPQ', tngoLast: 58, prevClose: 57.5 },
        ]));
        const quotes = await getTiingoQuotes(['SCHD', 'JEPQ', 'TADAWUL:2222']);
        expect(Object.keys(quotes).sort()).toEqual(['JEPQ', 'SCHD']);
        expect(fetchMock.mock.calls[0][0]).toBe('https://api.tiingo.com/iex/?tickers=jepq%2Cschd');
    });

    it('keeps five years of dividends with the latest price', async () => {
        vi.mocked(fetch).mockImplementation(async () => json(EOD));
        const result = await getTiingoDividends('SCHD');
        expect(result?.price).toBe(55);
        expect(result?.payouts).toHaveLength(5);
    });

    it('remembers a failure instead of asking again', async () => {
        const fetchMock = vi.mocked(fetch);
        fetchMock.mockImplementation(async () => json({ detail: 'Invalid token.' }, 401));
        await expect(getTiingoDailyBars('SCHD')).resolves.toBeNull();
        await expect(getTiingoDailyBars('SCHD')).resolves.toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('stops short of the free plan\'s 50 requests an hour', async () => {
        const fetchMock = vi.mocked(fetch);
        fetchMock.mockImplementation(async () => json(EOD));
        const symbols = Array.from({ length: 60 }, (_, i) => `T${i}`);
        for (const s of symbols) await getTiingoDailyBars(s);
        expect(fetchMock).toHaveBeenCalledTimes(45);
    });
});

describe('getDailyBarsWithSource', () => {
    beforeEach(async () => {
        h.key = 'tiingo-key-1234';
        await resetTiingoState();
        vi.stubGlobal('fetch', vi.fn());
    });
    afterEach(() => vi.unstubAllGlobals());

    it('uses Yahoo when it answers', async () => {
        vi.mocked(fetch).mockImplementation(async () => json({
            chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: [1764772200], indicators: { quote: [{ open: [27], close: [27.5] }] } }] },
        }));
        const result = await getDailyBarsWithSource('SCHD');
        expect(result?.source).toBe('yahoo');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('falls back to Tiingo when Yahoo is unreachable', async () => {
        vi.mocked(fetch).mockImplementation(async (input) => {
            const url = String(input);
            if (url.includes('yahoo.com')) throw new TypeError('fetch failed');
            return json([row('2026-12-02', 27), row('2026-12-03', 27.5)]);
        });
        const result = await getDailyBarsWithSource('SCHD', '3mo');
        expect(result?.source).toBe('tiingo');
        expect(result?.bars.at(-1)?.close).toBe(27.5);
    });

    it('keeps Yahoo\'s "no history" answer without asking Tiingo', async () => {
        vi.mocked(fetch).mockImplementation(async () => new Response('', { status: 404 }));
        await expect(getDailyBarsWithSource('ZZZZQ')).resolves.toEqual({ bars: [], source: 'yahoo' });
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
