import { describe, it, expect } from 'vitest';
import {
    businessQuantDividends,
    dividendFrequency,
    dividendsFromYahooChart,
    nextExDate,
    summarizeDividends,
    yahooDividendSymbol,
    type Payout,
} from '@/lib/dividends';

// QQQI as Yahoo answered on 2026-12-04 (trimmed): `date` is the ex-date's 9:30 New York open in UTC seconds
const yahooQqqi = {
    chart: {
        result: [{
            meta: { currency: 'USD', regularMarketPrice: 49.095, gmtoffset: -18000 },
            events: {
                dividends: {
                    '1785556800': { amount: 0.652, date: 1787146200 }, // 2026-08-19
                    '1788235200': { amount: 0.634, date: 1789565400 }, // 2026-09-16
                    '1790827200': { amount: 0.634, date: 1792589400 }, // 2026-10-21
                    '1793505600': { amount: 0.584, date: 1795012200 }, // 2026-11-18
                },
            },
        }],
    },
};

const monthly = (amounts: number[], start = '2025-12-24'): Payout[] => {
    // newest first, one a month back from `start`'s month
    const [y, m, d] = start.split('-').map(Number);
    return amounts.map((amount, i) => {
        const date = new Date(Date.UTC(y, m - 1 + i, d)).toISOString().slice(0, 10);
        return { exDate: date, payDate: null, amount };
    }).reverse();
};

describe('dividendsFromYahooChart', () => {
    it('turns events into exchange-local ex-dates, newest first', () => {
        const parsed = dividendsFromYahooChart(yahooQqqi)!;
        expect(parsed.currency).toBe('USD');
        expect(parsed.price).toBe(49.095);
        expect(parsed.payouts.map((p) => p.exDate)).toEqual(['2026-11-18', '2026-10-21', '2026-09-16', '2026-08-19']);
        expect(parsed.payouts[0].amount).toBe(0.584);
    });

    it('answers an empty list for a symbol that never paid, and null for garbage', () => {
        expect(dividendsFromYahooChart({ chart: { result: [{ meta: { currency: 'USD', regularMarketPrice: 10 } }] } })!.payouts).toEqual([]);
        expect(dividendsFromYahooChart({ chart: { result: null, error: { code: 'Not Found' } } })).toBeNull();
    });
});

describe('businessQuantDividends', () => {
    it('reads pay dates, the trailing total and a declared next date', () => {
        const parsed = businessQuantDividends({
            metadata: { ttmdividend: 7.57, nextdividend: null },
            data: [
                { dividend: 0.58, ex_date: '2026-11-18', payment_date: '2026-11-20' },
                { dividend: 0.63, ex_date: '2026-10-21', payment_date: '2026-10-23' },
            ],
        })!;
        expect(parsed.ttmAmount).toBe(7.57);
        expect(parsed.nextExDate).toBeNull();
        expect(parsed.payouts[0]).toEqual({ exDate: '2026-11-18', payDate: '2026-11-20', amount: 0.58 });
    });
});

describe('dividendFrequency', () => {
    it('tells monthly from quarterly', () => {
        expect(dividendFrequency(monthly([1, 1, 1, 1, 1, 1]))).toBe(12);
        const quarterly = ['2026-09-24', '2026-06-25', '2026-03-25', '2025-12-10'].map((exDate) => ({ exDate, payDate: null, amount: 0.25 }));
        expect(dividendFrequency(quarterly)).toBe(4);
        expect(dividendFrequency([])).toBeNull();
    });
});

describe('nextExDate', () => {
    const payouts = dividendsFromYahooChart(yahooQqqi)!.payouts;
    it('estimates from the usual gap', () => {
        const next = nextExDate(payouts, 12, '2026-12-04')!;
        expect(next.estimated).toBe(true);
        expect(next.date > '2026-12-04').toBe(true);
        expect(next.date < '2026-12-31').toBe(true);
    });
    it('prefers a declared date', () => {
        expect(nextExDate(payouts, 12, '2026-12-04', '2026-12-17')).toEqual({ date: '2026-12-17', estimated: false, amount: null });
    });
    it('gives up on a payer that stopped', () => {
        expect(nextExDate(payouts, 12, '2027-06-01')).toBeNull();
    });
});

describe('summarizeDividends', () => {
    it('counts one year of a monthly payer once, even when dates drift into a thirteenth', () => {
        // 13 monthly ex-dates whose oldest falls just inside the 365-day window
        const payouts = monthly(Array(13).fill(0.5), '2025-12-05');
        const summary = summarizeDividends({ source: 'yahoo', currency: 'USD', price: 50, payouts, today: '2026-12-04' });
        expect(summary.frequency).toBe(12);
        expect(summary.ttmCount).toBe(12);
        expect(summary.ttmAmount).toBeCloseTo(6);
        expect(summary.ttmYield).toBeCloseTo(12);
        expect(summary.forwardYield).toBeCloseTo(12);
    });

    it('takes pay dates from Business Quant and checks its trailing total', () => {
        const yahoo = dividendsFromYahooChart(yahooQqqi)!;
        const summary = summarizeDividends({
            source: 'yahoo',
            currency: 'USD',
            price: 50,
            payouts: yahoo.payouts,
            businessQuant: {
                ttmAmount: 2.5,
                nextExDate: null,
                payouts: [{ exDate: '2026-11-18', payDate: '2026-11-20', amount: 0.58 }],
            },
            today: '2026-12-04',
        });
        expect(summary.payouts[0].payDate).toBe('2026-11-20');
        expect(summary.payouts[0].amount).toBe(0.584); // Yahoo's three decimals kept
        expect(summary.ttmAmount).toBeCloseTo(2.504);
        expect(summary.check).toEqual({ ttmAmount: 2.5, agrees: true });
    });

    it('leaves out a declared payout from the trailing total but shows it as next', () => {
        const yahoo = dividendsFromYahooChart(yahooQqqi)!;
        const summary = summarizeDividends({
            source: 'yahoo', currency: 'USD', price: 50, payouts: yahoo.payouts, today: '2026-12-04',
            businessQuant: { ttmAmount: null, nextExDate: null, payouts: [{ exDate: '2026-12-16', payDate: '2026-12-18', amount: 0.6 }] },
        });
        expect(summary.ttmAmount).toBeCloseTo(2.504);
        expect(summary.next).toEqual({ date: '2026-12-16', estimated: false, amount: 0.6 });
    });
});

describe('yahooDividendSymbol', () => {
    it('uses a dash for share classes', () => {
        expect(yahooDividendSymbol('brk.b')).toBe('BRK-B');
        expect(yahooDividendSymbol('../x')).toBeNull();
    });
});
