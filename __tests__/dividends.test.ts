import { describe, it, expect } from 'vitest';
import { dividendFrequency, nextExDate, summarizeDividends, type Payout } from '@/lib/dividends';
import { barsFromTiingo, payoutsFromBars } from '@/lib/tiingo';

// QQQI's last four distributions, as Tiingo daily rows carry them (divCash on the ex-date)
const row = (date: string, divCash = 0) => ({ date: `${date}T00:00:00.000Z`, open: 49, high: 49.5, low: 48.5, close: 49.1, adjClose: 49.1, divCash, splitFactor: 1 });
const qqqiPayouts = payoutsFromBars(barsFromTiingo([
    row('2026-08-19', 0.652), row('2026-08-20'), row('2026-09-16', 0.634), row('2026-10-21', 0.634), row('2026-11-18', 0.584), row('2026-12-03'),
])!);

const monthly = (amounts: number[], start = '2025-12-24'): Payout[] => {
    // newest first, one a month back from `start`'s month
    const [y, m, d] = start.split('-').map(Number);
    return amounts.map((amount, i) => {
        const date = new Date(Date.UTC(y, m - 1 + i, d)).toISOString().slice(0, 10);
        return { exDate: date, payDate: null, amount };
    }).reverse();
};

describe('payouts from Tiingo bars', () => {
    it('lists ex-dates newest first, with no pay dates', () => {
        expect(qqqiPayouts.map((p) => p.exDate)).toEqual(['2026-11-18', '2026-10-21', '2026-09-16', '2026-08-19']);
        expect(qqqiPayouts[0]).toEqual({ exDate: '2026-11-18', payDate: null, amount: 0.584 });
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
    const payouts = qqqiPayouts;
    it('estimates from the usual gap', () => {
        const next = nextExDate(payouts, 12, '2026-12-04')!;
        expect(next.estimated).toBe(true);
        expect(next.date > '2026-12-04').toBe(true);
        expect(next.date < '2026-12-31').toBe(true);
    });
    it('prefers a date passed in as declared', () => {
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
        const summary = summarizeDividends({ source: 'tiingo', currency: 'USD', price: 50, payouts, today: '2026-12-04' });
        expect(summary.frequency).toBe(12);
        expect(summary.ttmCount).toBe(12);
        expect(summary.ttmAmount).toBeCloseTo(6);
        expect(summary.ttmYield).toBeCloseTo(12);
        expect(summary.forwardYield).toBeCloseTo(12);
    });

    it('leaves an upcoming ex-date out of the trailing total but shows it as next', () => {
        const payouts = [{ exDate: '2026-12-16', payDate: null, amount: 0.6 }, ...qqqiPayouts];
        const summary = summarizeDividends({ source: 'tiingo', currency: 'USD', price: 50, payouts, today: '2026-12-04' });
        expect(summary.ttmAmount).toBeCloseTo(2.504);
        expect(summary.next).toEqual({ date: '2026-12-16', estimated: false, amount: 0.6 });
    });
});
