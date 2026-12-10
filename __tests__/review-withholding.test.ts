import { describe, expect, it } from 'vitest';
import { keepByExDate, keptPayments, withholdingByYear, MAX_PAY_LAG, type WithholdingFlow } from '@/lib/review/withholding';
import { buildSeries, type SeriesBar } from '@/lib/chart/series';
import { periodStats } from '@/lib/chart/stats';
import { addDays, isTradingDay } from '@/lib/nyse-calendar';
import { annualReview, type AnnualEntry } from '@/lib/review/annual';

const dist = (date: string, cents: number): WithholdingFlow => ({ date, amountCents: cents, kind: 'distribution' });
const tax = (date: string, cents: number): WithholdingFlow => ({ date, amountCents: cents, kind: 'withholding' });

describe('kept share per payment (R47, B151, B152)', () => {
    it('B151: 100 paid, 30 withheld the same day, +30 at year end: k = 1.00; without the adjustment k = 0.70', () => {
        expect(keptPayments([dist('2026-03-05', 10_000), tax('2026-03-05', -3_000), tax('2026-12-28', 3_000)])[0].keep).toBeCloseTo(1, 12);
        expect(keptPayments([dist('2026-03-05', 10_000), tax('2026-03-05', -3_000)])[0].keep).toBeCloseTo(0.7, 12);
    });
    it('B152: three payments 100, 200, 300 and +60 at year end are given 10, 20, 30', () => {
        const p = keptPayments([dist('2026-02-05', 10_000), dist('2026-05-05', 20_000), dist('2026-08-05', 30_000), tax('2026-12-28', 6_000)]);
        expect(p.map((x) => x.adjustCents)).toEqual([1_000, 2_000, 3_000]);
        // another year's adjustment stays in its own year
        const q = keptPayments([dist('2025-11-05', 10_000), dist('2026-02-05', 10_000), tax('2026-12-28', 1_000)]);
        expect(q.map((x) => x.adjustCents)).toEqual([0, 1_000]);
    });
});

// Sessions from 2026-03-02 on, ex-date on the first one
const sessions = (n: number) => {
    const out: string[] = [];
    for (let d = '2026-03-02'; out.length < n; d = addDays(d, 1)) if (isTradingDay(d)) out.push(d);
    return out;
};

describe('pay date to ex-date (R47, B153)', () => {
    const days = sessions(20);
    const bars = days.map((date, i) => ({ date, divCash: i === 0 ? 0.5 : 0 }));
    it('paid 2 sessions after the ex-date: matched', () => {
        const r = keepByExDate(keptPayments([dist(days[2], 5_000), tax(days[2], -1_500)]), bars);
        expect(r.keep).toEqual({ [days[0]]: 0.7 });
        expect(r.warnings).toEqual([]);
    });
    it('11 sessions apart: not matched, a warning, no guess', () => {
        expect(MAX_PAY_LAG).toBe(10);
        const r = keepByExDate(keptPayments([dist(days[11], 5_000)]), bars);
        expect(r.keep).toEqual({});
        expect(r.warnings).toEqual([days[11]]);
        expect(keepByExDate(keptPayments([dist(days[10], 5_000)]), bars).matched).toBe(1);
    });
});

describe('the after-tax line with ledger k (R47, B154)', () => {
    const days = sessions(60);
    const bars: SeriesBar[] = days.map((date, i) => ({ date, open: 50 + i * 0.1, high: 51 + i * 0.1, low: 49 + i * 0.1, close: 50 + i * 0.1, divCash: i % 20 === 5 ? 0.6 : 0, splitFactor: 1 }));
    const exDates = days.filter((_, i) => i % 20 === 5);
    it('k on the ex-dates it has, 1 − w elsewhere; k = 0.7 everywhere is the same as w = 30%', () => {
        const all07 = Object.fromEntries(exDates.map((d) => [d, 0.7]));
        expect(buildSeries(bars, 0.3, all07)).toEqual(buildSeries(bars, 0.3));
        const mixed = buildSeries(bars, 0.3, { [exDates[0]]: 1 });
        const plain = buildSeries(bars, 0.3);
        const pre = buildSeries(bars, 0.3);
        // the price and pre-tax lines never change
        expect(mixed.map((p) => [p.price, p.trPre])).toEqual(pre.map((p) => [p.price, p.trPre]));
        const i = days.indexOf(exDates[0]);
        expect(mixed[i].trPost / mixed[i - 1].trPost).toBeCloseTo((1 + 0.6 / bars[i].close) * bars[i].close / bars[i - 1].close, 12);
        // after a k = 1 ex-date, the next ones use 1 − w again: same step as the plain line
        const j = days.indexOf(exDates[1]);
        expect(mixed[j].trPost / mixed[j - 1].trPost).toBeCloseTo(plain[j].trPost / plain[j - 1].trPost, 12);
    });
    it('the distribution rate uses the kept share where there is one', () => {
        const pts = buildSeries(bars, 0.3);
        const markers = exDates.map((d) => ({ date: d, amount: 0.6 }));
        const assumed = periodStats('X', pts, markers, 0.3)!.distYield!;
        const actual = periodStats('X', pts, markers.map((m) => ({ ...m, keep: 1 })), 0.3)!.distYield!;
        expect(actual / assumed).toBeCloseTo(1 / 0.7, 9);
    });
});

describe('each year: paid, withheld, rate (R47)', () => {
    it('withheld includes the year-end adjustment; the rate is withheld ÷ paid', () => {
        expect(withholdingByYear([dist('2026-03-05', 10_000), tax('2026-03-05', -3_000), tax('2026-12-28', 1_000)])).toEqual([{ year: 2026, grossCents: 10_000, withheldCents: 2_000, rate: 0.2 }]);
        const entries: AnnualEntry[] = [
            { account: 'schwab', kind: 'cash_flow', date: '2026-01-05', amountCents: 100_000, type: 'deposit' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-03-05', amountCents: 10_000, type: 'distribution', symbol: 'QQQI', action: 'Qualified Dividend' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-03-05', amountCents: -3_000, type: 'other', symbol: 'QQQI', action: 'NRA Tax Adj' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-12-28', amountCents: 1_000, type: 'other', symbol: 'QQQI', action: 'NRA Tax Adj' },
        ];
        const y = annualReview({ entries, close: () => null, today: '2026-12-31' }).years[0];
        expect(y).toMatchObject({ distributionsGrossCents: 10_000, withheldCents: 2_000, withheldRate: 0.2, distributionsNetCents: 8_000 });
    });
});
