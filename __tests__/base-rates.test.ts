import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseRates, type RateBar } from '@/lib/base-rates';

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
