import { describe, it, expect } from 'vitest';
import { barsFromChart } from '@/lib/market/daily-bars';

// Yahoo stamps daily bars at the 09:30 New York open; gmtoffset is the exchange's offset in seconds
const chart = (timestamp: number[], open: (number | null)[], close: (number | null)[], gmtoffset = -18000) =>
    ({ chart: { result: [{ meta: { gmtoffset }, timestamp, indicators: { quote: [{ open, close }] } }] } });

describe('barsFromChart', () => {
    it('keeps exchange dates, opens and closes, oldest first', () => {
        // 2026-12-02 and 2026-12-03, 09:30 EST = 14:30 UTC
        const bars = barsFromChart(chart([1796225400, 1796311800], [49.5, 49.8], [49.75, 50.1]));
        expect(bars).toEqual([
            { date: '2026-12-02', open: 49.5, close: 49.75 },
            { date: '2026-12-03', open: 49.8, close: 50.1 },
        ]);
    });

    it('drops bars with a missing open or close', () => {
        const bars = barsFromChart(chart([1796225400, 1796311800], [null, 49.8], [49.75, 50.1]));
        expect(bars?.map((b) => b.date)).toEqual(['2026-12-03']);
    });

    it('lets a repeated date keep the later row', () => {
        const bars = barsFromChart(chart([1796311800, 1796325000], [49.8, 49.8], [50.0, 50.2]));
        expect(bars).toEqual([{ date: '2026-12-03', open: 49.8, close: 50.2 }]);
    });

    it('uses the exchange offset, not UTC, for the date', () => {
        // 2026-12-03 23:30 New York is already 12-04 in UTC
        expect(barsFromChart(chart([1796358600], [50], [50]))?.[0].date).toBe('2026-12-03');
    });

    it('returns null for anything that is not a chart', () => {
        expect(barsFromChart({})).toBeNull();
        expect(barsFromChart(null)).toBeNull();
    });
});
