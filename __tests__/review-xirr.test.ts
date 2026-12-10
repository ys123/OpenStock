import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { xirr } from '@/lib/review/xirr';
import { annualReview, periodFlows, valueAt, type AnnualEntry } from '@/lib/review/annual';

const full = JSON.parse(readFileSync(new URL('./fixtures/review/reference-full.json', import.meta.url), 'utf8')) as { flows55: [string, number][]; xirr55: number; xirrCase: number };
const cents = (usd: number) => Math.round(usd * 100);

describe('xirr (R37)', () => {
    it('B118: the 4-flow case is 7.796449% and the 55-flow series 0.979583%, as review_results.txt (and Excel =XIRR) say', () => {
        const r4 = xirr([
            { date: '2026-01-12', cents: -100_000 }, { date: '2026-04-09', cents: -100_000 },
            { date: '2026-07-09', cents: -100_000 }, { date: '2026-12-03', cents: 315_000 },
        ])!;
        expect(Math.abs(r4 * 100 - 7.796449)).toBeLessThan(0.01);
        expect(Math.abs(r4 - full.xirrCase)).toBeLessThan(1e-9);

        // review_checks.py's 55 flows: 54 buys of -$200 and the value at the 2026-12-03 close (to the cent here)
        expect(full.flows55).toHaveLength(55);
        const r55 = xirr(full.flows55.map(([date, usd]) => ({ date, cents: cents(usd) })))!;
        expect(Math.abs(r55 * 100 - 0.979583)).toBeLessThan(0.01);
    });

    it('B121: no answer without both directions, without two flows, or for zero flows', () => {
        expect(xirr([{ date: '2026-01-02', cents: -1000 }])).toBeNull();
        expect(xirr([{ date: '2026-01-02', cents: -1000 }, { date: '2026-02-02', cents: -1000 }])).toBeNull();
        expect(xirr([{ date: '2026-01-02', cents: -1000 }, { date: '2026-02-02', cents: 0 }])).toBeNull();
        expect(xirr([])).toBeNull();
    });

    it('falls back to bisection for a large loss and stays within −99% … +1000%', () => {
        const r = xirr([{ date: '2025-01-02', cents: -100_000 }, { date: '2026-01-02', cents: 5_000 }])!;
        expect(r).toBeGreaterThanOrEqual(-0.99);
        expect(r).toBeCloseTo(-0.95, 6);
        const up = xirr([{ date: '2025-01-02', cents: -100_000 }, { date: '2025-07-02', cents: 150_000 }])!;
        expect(up).toBeGreaterThan(1);
    });
});

// A small two-account ledger: QQQI at Schwab from 2025-06, an IBKR stock from 2026
const prices: Record<string, Record<string, number>> = {
    QQQI: { '2025-06-10': 50, '2025-12-31': 52, '2026-06-10': 51, '2026-12-09': 54 },
    NVDA: { '2026-03-02': 100, '2026-12-09': 120 },
};
const close = (symbol: string, date: string) => {
    const s = prices[symbol];
    const d = s && Object.keys(s).filter((k) => k <= date).sort().at(-1);
    return d ? s[d] : null;
};
const deposit = (account: 'schwab' | 'ibkr', date: string, usd: number): AnnualEntry => ({ account, kind: 'cash_flow', date, amountCents: cents(usd), type: 'deposit' });
const buy = (account: 'schwab' | 'ibkr', date: string, symbol: string, qty: number, price: number): AnnualEntry => ({ account, kind: 'fill', date, symbol, qty, amountCents: -cents(qty * price) });

const base: AnnualEntry[] = [
    deposit('schwab', '2025-06-09', 1000), buy('schwab', '2025-06-10', 'QQQI', 20, 50),
    deposit('schwab', '2026-06-09', 510), buy('schwab', '2026-06-10', 'QQQI', 10, 51),
    deposit('ibkr', '2026-03-01', 1000), buy('ibkr', '2026-03-02', 'NVDA', 10, 100),
];

describe('annual review (R37)', () => {
    const today = '2026-12-10'; // valuation: the 2026-12-09 close

    it('B119: a distribution changes the value, not the number of flows', () => {
        const flowsBefore = periodFlows(base, null, '2026-12-09', null, valueAt(base, '2026-12-09', close));
        const withDist = [...base, { account: 'schwab' as const, kind: 'cash_flow' as const, date: '2026-07-01', amountCents: 2000, type: 'distribution', symbol: 'QQQI' }];
        const flowsAfter = periodFlows(withDist, null, '2026-12-09', null, valueAt(withDist, '2026-12-09', close));
        expect(flowsAfter).toHaveLength(flowsBefore.length);
        expect(flowsAfter.at(-1)!.cents - flowsBefore.at(-1)!.cents).toBe(2000);
    });

    it('B120: each year by hand; the year the account opened has no start value', () => {
        const r = annualReview({ entries: base, close, today });
        expect(r.valuationDate).toBe('2026-12-09');
        const y2025 = r.years.find((y) => y.year === 2025)!;
        const y2026 = r.years.find((y) => y.year === 2026)!;
        expect(y2026.ytd).toBe(true);
        // 2025, Schwab: −1000 on 06-09, +20×52 = 1040 on 12-31 (opening year: no start value)
        expect(y2025.xirr.schwab).toBeCloseTo(xirr([{ date: '2025-06-09', cents: -100_000 }, { date: '2025-12-31', cents: 104_000 }])!, 12);
        expect(y2025.xirr.ibkr).toBeNull();
        expect(y2025.endValueCents).toBe(104_000);
        // 2026, Schwab: −1040 at the 2025-12-31 value, −510 on 06-09, +30×54 = 1620 on 12-09
        expect(y2026.xirr.schwab).toBeCloseTo(xirr([{ date: '2025-12-31', cents: -104_000 }, { date: '2026-06-09', cents: -51_000 }, { date: '2026-12-09', cents: 162_000 }])!, 12);
        // IBKR opened in 2026: −1000 on 03-01, +1200 on 12-09
        expect(y2026.xirr.ibkr).toBeCloseTo(xirr([{ date: '2026-03-01', cents: -100_000 }, { date: '2026-12-09', cents: 120_000 }])!, 12);
        // both: start = Schwab's 2025 value, then all deposits
        expect(y2026.xirr.all).toBeCloseTo(xirr([{ date: '2025-12-31', cents: -104_000 }, { date: '2026-03-01', cents: -100_000 }, { date: '2026-06-09', cents: -51_000 }, { date: '2026-12-09', cents: 282_000 }])!, 12);
        expect(y2026.depositsCents).toBe(151_000);
        // since opening, both accounts
        expect(r.sinceOpen.all!.xirr).toBeCloseTo(xirr([{ date: '2025-06-09', cents: -100_000 }, { date: '2026-03-01', cents: -100_000 }, { date: '2026-06-09', cents: -51_000 }, { date: '2026-12-09', cents: 282_000 }])!, 12);
    });

    it('B121: only deposits and a value of 0 give no rate, without an error', () => {
        const r = annualReview({ entries: [deposit('schwab', '2026-02-02', 500), { account: 'schwab', kind: 'cash_flow', date: '2026-02-03', amountCents: -50_000, type: 'other' }], close, today });
        expect(r.years[0].xirr.schwab).toBeNull();
        expect(r.sinceOpen.schwab!.xirr).toBeNull();
    });

    it('B122: a manual sell with its reason shows in that year', () => {
        const sell: AnnualEntry = { account: 'schwab', kind: 'fill', date: '2026-09-01', symbol: 'QQQI', qty: -5, amountCents: cents(5 * 52), note: '再平衡：超过参考比例' };
        const r = annualReview({ entries: [...base, sell], close, today, reminderDates: ['2026-03-11', '2026-12-01', '2025-08-01'] });
        const y2026 = r.years.find((y) => y.year === 2026)!;
        expect(y2026.sells).toEqual([{ date: '2026-09-01', symbol: 'QQQI', qty: 5, reason: '再平衡：超过参考比例' }]);
        expect(y2026.reminders).toBe(2);
        expect(r.years.find((y) => y.year === 2025)!.sells).toEqual([]);
    });

    it('distributions after withholding per year', () => {
        const rows: AnnualEntry[] = [...base,
            { account: 'schwab', kind: 'cash_flow', date: '2026-07-01', amountCents: 2000, type: 'distribution', symbol: 'QQQI', action: 'Qualified Dividend' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-07-01', amountCents: -200, type: 'other', symbol: 'QQQI', action: 'NRA Tax Adj' }];
        expect(annualReview({ entries: rows, close, today }).years.find((y) => y.year === 2026)!.distributionsNetCents).toBe(1800);
    });
});
