import { describe, expect, it } from 'vitest';
import {
    BAND_Z, buildSeries, dividendMarkers, rebase, resample, splitMarkers, validWithholding, volatilityBand, withholdingCheck,
    type DistributionFlow, type SeriesBar,
} from '@/lib/chart/series';
import { addDays, isTradingDay } from '@/lib/nyse-calendar';

// R27 (B73-B79): the chart data layer

// Trading days from `from`, n of them
function sessions(from: string, n: number): string[] {
    const out: string[] = [];
    for (let d = from; out.length < n; d = addDays(d, 1)) if (isTradingDay(d)) out.push(d);
    return out;
}
const bar = (date: string, close: number, divCash = 0, splitFactor = 1): SeriesBar => ({ date, open: close, high: close, low: close, close, divCash, splitFactor });

describe('total return (B73, B74)', () => {
    it('before tax: matches a Tiingo-style adjClose over five years within 0.1 percentage point', () => {
        // a QQQ-like path: drift, noise and a quarterly 0.15% distribution
        const days = sessions('2021-12-01', 1260);
        let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
        let p = 380;
        const bars = days.map((d, i) => {
            p *= Math.exp(0.0005 + rnd() * 0.03);
            return bar(d, p, i > 0 && i % 63 === 0 ? p * 0.0015 : 0);
        });
        // Tiingo's adjClose: each ex-date scales all earlier closes by (1 − div / previous close)
        const adj = bars.map((b) => b.close);
        for (let i = 1; i < bars.length; i++) {
            if (!bars[i].divCash) continue;
            const f = 1 - bars[i].divCash / bars[i - 1].close;
            for (let j = 0; j < i; j++) adj[j] *= f;
        }
        const s = buildSeries(bars, 0);
        const ours = s.at(-1)!.trPre / s[0].trPre - 1;
        const tiingo = adj.at(-1)! / adj[0] - 1;
        expect(Math.abs(ours - tiingo)).toBeLessThan(0.001);
    });

    it('after tax: w = 0 matches before tax point for point; w = 30% reinvests $0.30 less of a $1 distribution', () => {
        const days = sessions('2026-01-05', 6);
        const bars = days.map((d, i) => bar(d, 100, i === 3 ? 1 : 0));
        const zero = buildSeries(bars, 0);
        expect(zero.map((p) => p.trPost)).toEqual(zero.map((p) => p.trPre));
        const s = buildSeries(bars, 0.3);
        expect(s.map((p) => p.price)).toEqual([100, 100, 100, 100, 100, 100]);
        expect(s[3].trPre - s[3].trPost).toBeCloseTo(0.3, 10);
        expect(s[3].trPre).toBeCloseTo(101, 10);
        expect(s[3].trPost).toBeCloseTo(100.7, 10);
    });

    it('a distribution on the first bar is not counted', () => {
        const s = buildSeries([bar('2026-01-05', 100, 1), bar('2026-01-06', 100)], 0);
        expect(s[1].trPre).toBe(100);
    });
});

describe('splits (B75)', () => {
    it('a 4:1 split leaves the price line continuous and shows once', () => {
        const d = sessions('2026-03-02', 4);
        const bars = [bar(d[0], 400), bar(d[1], 400), bar(d[2], 100, 0, 4), bar(d[3], 101)];
        const s = buildSeries(bars, 0.3);
        expect(s.map((p) => p.price)).toEqual([100, 100, 100, 101]);
        expect(s.map((p) => p.trPost)).toEqual([100, 100, 100, 101]);
        expect(splitMarkers(bars)).toEqual([{ date: d[2], ratio: 4 }]);
    });
    it('distributions before a split are restated per share of today', () => {
        const d = sessions('2026-03-02', 3);
        const s = buildSeries([bar(d[0], 200), bar(d[1], 200, 2), bar(d[2], 100, 0, 2)], 0);
        expect(s[1].trPre).toBeCloseTo(101, 10);
        expect(dividendMarkers([bar(d[1], 200, 2)])).toEqual([{ date: d[1], amount: 2 }]);
    });
});

describe('window start (B76)', () => {
    it('the three lines start at the same point in any window', () => {
        const d = sessions('2026-01-05', 30);
        const s = buildSeries(d.map((x, i) => bar(x, 100 + i, i % 7 === 3 ? 0.5 : 0)), 0.3);
        for (const from of [d[0], d[5], d[11], d[29]]) {
            const w = rebase(s, from);
            expect(w[0].trPre).toBeCloseTo(w[0].price, 10);
            expect(w[0].trPost).toBeCloseTo(w[0].price, 10);
        }
    });
});

describe('weekly and monthly (B77)', () => {
    it('each week is its last trading day, holiday weeks included', () => {
        // Thanksgiving week 2026: Thursday 26 is closed; the 2026-12-25 week ends on Thursday 24 (Christmas)
        const d = sessions('2026-11-16', 30);
        const s = buildSeries(d.map((x, i) => bar(x, 100 + i)), 0);
        const weeks = resample(s, 'week');
        expect(weeks.map((p) => p.date)).toContain('2026-11-27');
        expect(weeks.map((p) => p.date)).toContain('2026-12-24');
        for (const w of weeks) {
            const day = s.find((p) => p.date === w.date)!;
            expect([w.price, w.trPre, w.trPost]).toEqual([day.price, day.trPre, day.trPost]);
        }
        const months = resample(s, 'month');
        expect(months.map((p) => p.date)).toEqual(['2026-11-30', d.at(-1)]);
    });
});

describe('withholding check (B78)', () => {
    const today = '2026-12-09';
    const flows = (rate: number): DistributionFlow[] => ['2026-03-01', '2026-06-01', '2026-09-01', '2026-12-01'].flatMap((date) => [
        { date, amountCents: 10_000, kind: 'distribution' as const },
        { date, amountCents: -Math.round(10_000 * rate), kind: 'withholding' as const },
    ]);
    it('15% withheld against a 30% setting: hint', () => {
        expect(withholdingCheck(flows(0.15), 0.3, today)).toEqual({ actual: 0.15, payments: 4 });
    });
    it('1 point apart: no hint; under 3 payments: no hint', () => {
        expect(withholdingCheck(flows(0.29), 0.3, today)).toBeNull();
        expect(withholdingCheck(flows(0.15).slice(0, 4), 0.3, today)).toBeNull();
    });
    it('only the last 12 months count', () => {
        const old = flows(0.15).map((f) => ({ ...f, date: f.date.replace('2026', '2024') }));
        expect(withholdingCheck(old, 0.3, today)).toBeNull();
    });
    it('the setting is 0% to 30% in 5% steps', () => {
        expect(validWithholding(0.15)).toBe(0.15);
        expect(validWithholding(0.12)).toBeNull();
        expect(validWithholding(0.35)).toBeNull();
        expect(validWithholding(-0.05)).toBeNull();
    });
});

describe('normal range band (B79)', () => {
    it('day 20 bounds follow close × exp(±1.645 σ √20)', () => {
        // alternating ±1% log returns: σ is known exactly
        const d = sessions('2025-06-02', 300);
        let p = 100;
        const bars = d.map((x, i) => {
            if (i > 0) p *= Math.exp(i % 2 ? 0.01 : -0.01);
            return bar(x, p);
        });
        const rets = Array.from({ length: 252 }, (_, i) => ((300 - 252 + i) % 2 ? 0.01 : -0.01));
        const m = rets.reduce((a, b) => a + b, 0) / rets.length;
        const sigma = Math.sqrt(rets.reduce((a, x) => a + (x - m) ** 2, 0) / (rets.length - 1));
        const band = volatilityBand(bars)!;
        expect(band.estimated).toBe(false);
        expect(Math.abs(band.sigma - sigma)).toBeLessThan(1e-12);
        const last = band.points[19];
        expect(Math.abs(last.upper - p * Math.exp(BAND_Z * sigma * Math.sqrt(20)))).toBeLessThan(1e-9);
        expect(Math.abs(last.lower - p * Math.exp(-BAND_Z * sigma * Math.sqrt(20)))).toBeLessThan(1e-9);
        expect(band.points).toHaveLength(20);
        expect(band.points.every((x) => isTradingDay(x.date))).toBe(true);
        expect(band.points[0].date > d.at(-1)!).toBe(true);
    });
    it('under 10 sessions: no band; under a year: the estimate, marked', () => {
        const d = sessions('2026-11-02', 30);
        expect(volatilityBand(d.slice(0, 9).map((x) => bar(x, 100)))).toBeNull();
        const est = volatilityBand(d.map((x, i) => bar(x, 100 + (i % 2))), { estimate: () => 0.02 })!;
        expect(est.estimated).toBe(true);
        expect(est.sigma).toBe(0.02);
        expect(volatilityBand(d.map((x) => bar(x, 100)))).toBeNull(); // no estimator given
    });
});
