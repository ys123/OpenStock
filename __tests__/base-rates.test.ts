import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseRates, estimatedBaseRates, scaledTouch, volatilityRatio, type RateBar } from '@/lib/base-rates';

// reference/QQQ.csv from the handoff: datetime;open;high;low;close;volume, newest first, unadjusted
const qqq: RateBar[] = readFileSync(join(__dirname, 'fixtures/QQQ.csv'), 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('datetime'))
    .map((line) => {
        const [date, , , low, close] = line.split(';');
        return { date, low: Number(low), close: Number(close) };
    });

describe('base rates (A8)', () => {
    // reference/results.txt, QQQ part A: 1周 曾跌破 87.4%; 1月 到期仍低于 33.0%, 曾跌破 92.9%, 最大浮亏中位数 -2.6%; 1年 到期仍低于 12.9%
    it('matches the Python reference for QQQ within 0.1 percentage points', () => {
        const r = baseRates(qqq)!;
        expect(r.n).toBe(2600);
        expect(Math.abs(r.touch5! * 100 - 87.4)).toBeLessThanOrEqual(0.1);
        expect(Math.abs(r.touch21! * 100 - 92.9)).toBeLessThanOrEqual(0.1);
        expect(Math.abs(r.below21! * 100 - 33.0)).toBeLessThanOrEqual(0.1);
        expect(Math.abs(r.below252! * 100 - 12.9)).toBeLessThanOrEqual(0.1);
        expect(Math.abs(r.medianMae21! * 100 - -2.6)).toBeLessThanOrEqual(0.1);
        expect([r.from, r.to]).toEqual(['2016-08-02', '2026-12-03']);
    });

    it('needs 300 sessions of history', () => {
        expect(baseRates(qqq.slice(0, 299))).toBeNull();
        const short = baseRates(qqq.slice(0, 300))!;
        expect(short.touch21).not.toBeNull();
        expect(short.below252).toBeNull(); // 300 <= 252 + 50
    });

    it('does not read a split as a crash', () => {
        const flat = Array.from({ length: 400 }, (_, i) => ({ date: `2020-01-01+${String(i).padStart(3, '0')}`, close: 100 + (i % 2), low: 99 }));
        const split = flat.map((b, i) => (i < 200 ? b : { ...b, close: b.close / 2, low: b.low / 2, splitFactor: i === 200 ? 2 : 1 }));
        expect(baseRates(split)).toEqual(baseRates(flat));
    });
});

// A synthetic new listing with exactly twice QQQ's daily log returns over QQQ's last `days` sessions; its low sits
// twice as far (in log terms) below its close as QQQ's does.
function twiceAsVolatile(days: number): RateBar[] {
    const recent = [...qqq].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-days);
    let price = 20;
    return recent.map((b, i) => {
        if (i > 0) price *= (b.close / recent[i - 1].close) ** 2;
        return { date: b.date, close: price, low: price * (b.low / b.close) ** 2 };
    });
}

describe('base rates for a newly listed stock (A15, B6)', () => {
    it('finds k = 2 for a series twice as volatile as QQQ', () => {
        expect(volatilityRatio(twiceAsVolatile(120), qqq)).toBeCloseTo(2, 6);
        expect(volatilityRatio(qqq.slice(0, 50), qqq)).toBeCloseTo(1, 6);
    });

    it('reads QQQ at the threshold divided by k', () => {
        const est = estimatedBaseRates(twiceAsVolatile(120), qqq)!;
        const ref = baseRates(qqq)!;
        expect(est.estimate).toEqual({ k: expect.closeTo(2, 6), sessions: 120, reference: 'QQQ' });
        expect(est.touch21).toBe(ref.touch21); // a dip of 0% scales to 0%
        expect(est.medianMae21!).toBeCloseTo(2 * ref.medianMae21!, 6);
        // "21 sessions, down more than 5%" for the stock is QQQ's "down more than 2.5%"
        expect(scaledTouch(qqq, est.estimate!.k, 21, 0.05)).toBeCloseTo(scaledTouch(qqq, 1, 21, 0.025)!, 2);
        expect(scaledTouch(qqq, 1, 21, 0.025)!).toBeLessThan(ref.touch21!);
        expect(est.to).toBe('2026-12-03');
    });

    it('shows nothing under 10 sessions and uses its own history from 300', () => {
        expect(estimatedBaseRates(twiceAsVolatile(9), qqq)).toBeNull();
        expect(volatilityRatio(twiceAsVolatile(9), qqq)).toBeNull();
        expect(estimatedBaseRates(twiceAsVolatile(10), qqq)?.estimate?.sessions).toBe(10);
        expect(estimatedBaseRates(qqq.slice(0, 300), qqq)).toBeNull();
    });
});
