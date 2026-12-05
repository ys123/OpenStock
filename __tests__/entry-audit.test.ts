import { describe, expect, it } from 'vitest';
import { auditEntries, isoWeekStart, stat, MIN_FILLS, type AuditBar, type AuditFill } from '@/lib/ledger/entry-audit';
import { addDays, isTradingDay } from '@/lib/nyse-calendar';

// A seeded random walk on NYSE trading days, with intraday lows under the close
function walk(start: string, sessions: number, seed = 7): AuditBar[] {
    let s = seed;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const bars: AuditBar[] = [];
    let close = 100;
    for (let d = start; bars.length < sessions; d = addDays(d, 1)) {
        if (!isTradingDay(d)) continue;
        close *= 1 + (rnd() - 0.5) * 0.04;
        bars.push({ date: d, close, low: close * (1 - rnd() * 0.01) });
    }
    return bars;
}

const weeks = (bars: AuditBar[]) => {
    const out = new Map<string, AuditBar[]>();
    for (const b of bars) out.set(isoWeekStart(b.date), [...(out.get(isoWeekStart(b.date)) ?? []), b]);
    return [...out.values()];
};

describe('entry audit (A9)', () => {
    const bars = walk('2025-01-06', 26 * 5 + 40);
    const first26 = weeks(bars).slice(0, MIN_FILLS);

    it('finds buying at the week’s highest close systematically worse than random', () => {
        const fills: AuditFill[] = first26.map((w) => {
            const top = w.reduce((m, b) => (b.close > m.close ? b : m));
            return { date: top.date, symbol: 'QQQI', price: top.close, qty: 1 };
        });
        const audit = auditEntries(fills, { QQQI: bars });
        expect(audit.n).toBe(26);
        expect(audit.verdict).toBe('worse');
        expect(audit.diff21!.t!).toBeLessThanOrEqual(-2);
    });

    it('finds a random day of the week no different', () => {
        let s = 99;
        const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
        const fills: AuditFill[] = first26.map((w) => {
            const b = w[Math.floor(rnd() * w.length)];
            return { date: b.date, symbol: 'QQQI', price: b.close, qty: 1 };
        });
        const audit = auditEntries(fills, { QQQI: bars });
        expect(audit.n).toBe(26);
        expect(audit.verdict).toBe('noDifference');
    });

    it('gives no verdict under 26 fills and skips fills without 21 sessions after them', () => {
        const last = bars[bars.length - 3];
        const fills: AuditFill[] = [
            ...first26.slice(0, 10).map((w) => ({ date: w[0].date, symbol: 'QQQI', price: w[0].close, qty: 2 })),
            { date: last.date, symbol: 'QQQI', price: last.close, qty: 1 }, // too recent
            { date: first26[0][1].date, symbol: 'QQQI', price: 1, qty: -1 },  // a sell
        ];
        const audit = auditEntries(fills, { QQQI: bars });
        expect(audit).toMatchObject({ n: 10, pending: 1, verdict: 'insufficient' });
    });

    it('measures the dip from the fill price and the random day from each close', () => {
        const flat: AuditBar[] = walk('2025-01-06', 40).map((b) => ({ ...b, close: 100, low: 99 }));
        const audit = auditEntries([{ date: flat[0].date, symbol: 'X', price: 101, qty: 1 }], { X: flat });
        expect(audit.fills[0].mine[21]).toBeCloseTo(99 / 101 - 1);
        expect(audit.fills[0].random[21]).toBeCloseTo(-0.01);
    });

    it('computes a one-sample t', () => {
        expect(stat([1, 2, 3])).toEqual({ mean: 2, t: 2 / (1 / Math.sqrt(3)) });
        expect(stat([])).toBeNull();
    });
});
