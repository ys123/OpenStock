import { describe, expect, it } from 'vitest';
import { cashEntries, cycleOf, dailyCash, fifoWaits, idleCash, idleTotals, opportunityCost, type CashEntry } from '@/lib/review/cycle';
import { DEFAULT_SCHEDULE } from '@/lib/plan-dates';

const NONE = new Set<string>();
const e = (date: string, dollars: number, kind: CashEntry['kind'], account: CashEntry['account'] = 'schwab'): CashEntry => ({ account, date, amountCents: Math.round(dollars * 100), kind });

describe('dollar-days (B164)', () => {
    it('deposit 1,000 on Monday, buy 1,000 on Wednesday: 2,000 dollar-days, 2 days of wait', () => {
        const entries = [e('2026-11-02', 1000, 'deposit'), e('2026-11-04', -1000, 'buy')];
        const cash = dailyCash(entries, '2026-11-02', '2026-11-04', NONE);
        expect([...cash.values()]).toEqual([100_000, 100_000, 0]);
        expect([...cash.values()].reduce((s, x) => s + x, 0) / 100).toBe(2000);
        expect(fifoWaits(entries)).toEqual([{ arrived: '2026-11-02', spent: '2026-11-04', amountCents: 100_000, days: 2, kind: 'deposit' }]);
    });

    it('a weekend carries Friday close; negative cash counts as 0', () => {
        const cash = dailyCash([e('2026-11-06', 500, 'deposit'), e('2026-11-09', -800, 'buy')], '2026-11-06', '2026-11-09', NONE);
        expect([...cash.entries()]).toEqual([['2026-11-06', 50_000], ['2026-11-07', 50_000], ['2026-11-08', 50_000], ['2026-11-09', 0]]);
    });
});

describe('first in, first out (B165)', () => {
    it('500 and 500 in, 600 then 400 bought: 500 and 100 wait to the first buy, 400 to the second', () => {
        const pieces = fifoWaits([
            e('2026-11-02', 500, 'deposit'), e('2026-11-03', 500, 'deposit'),
            e('2026-11-05', -600, 'buy'), e('2026-11-10', -400, 'buy'),
        ]);
        expect(pieces.map((p) => [p.arrived, p.spent, p.amountCents / 100, p.days])).toEqual([
            ['2026-11-02', '2026-11-05', 500, 3],
            ['2026-11-03', '2026-11-05', 100, 2],
            ['2026-11-03', '2026-11-10', 400, 7],
        ]);
    });

    it("a distribution's same-day withholding comes off the distribution, not the oldest deposit", () => {
        const pieces = fifoWaits([
            e('2026-11-02', 1000, 'deposit'), e('2026-11-03', 100, 'distribution'), e('2026-11-03', -30, 'other'),
            e('2026-11-04', -1070, 'buy'),
        ]);
        expect(pieces.map((p) => [p.kind, p.amountCents / 100, p.days])).toEqual([['deposit', 1000, 2], ['distribution', 70, 1]]);
    });

    it('a sell is a lot that is spent but never counted as a wait', () => {
        const pieces = fifoWaits([e('2026-11-02', 300, 'other'), e('2026-11-03', 200, 'deposit'), e('2026-11-05', -500, 'buy')]);
        expect(pieces.map((p) => [p.amountCents / 100, p.days])).toEqual([[200, 2]]);
    });
});

describe('opportunity cost (B166)', () => {
    it('cash 1,000 and the ETF +1% after tax that day: $10', () => {
        const cash = new Map([['2026-11-02', 100_000], ['2026-11-03', 100_000]]);
        const cost = opportunityCost(cash, ['2026-11-03'], new Map([['2026-11-03', 0.01]]), () => 100_000);
        expect(cost).toBeCloseTo(10, 10);
        expect(opportunityCost(cash, ['2026-11-03'], new Map(), () => 100_000)).toBeNull();
    });
});

describe('per cycle', () => {
    it('cycles tile the calendar; rows for cycles without a buy; the wait goes to the cycle the money arrived in', () => {
        const c = cycleOf('2026-11-10', DEFAULT_SCHEDULE);
        const entries = [e(c.d1, 1000, 'deposit'), e(c.next, -1000, 'buy')];
        const today = '2026-12-31';
        const returns = new Map<string, number>([[c.d1, 0.01]]);
        const rows = idleCash(entries, DEFAULT_SCHEDULE, today, returns);
        const first = rows.find((r) => r.key === c.key)!;
        expect(first.status).toBe('done');
        // 1,000 every calendar day of the cycle
        expect(first.avgIdleCents).toBe(100_000);
        expect(first.dollarDaysCents).toBe(100_000 * first.days);
        expect(first.waitDays).toBe(first.days);
        // the return on d1 is earned by the cash at the previous close (0)
        expect(first.opportunityUsd).toBe(0);
        const next = rows.find((r) => r.key === cycleOf(c.next, DEFAULT_SCHEDULE).key)!;
        expect(next.waitDays).toBeNull();
        expect(next.avgIdleCents).toBe(0);
        const totals = idleTotals(rows);
        expect(totals.waitDays).toBe(first.days);
    });

    it('accounts are kept apart', () => {
        const rows = idleCash([e('2026-11-10', 100, 'deposit'), e('2026-11-10', 300, 'deposit', 'ibkr')], DEFAULT_SCHEDULE, '2026-11-12', new Map());
        expect(rows.map((r) => [r.account, r.avgIdleCents])).toEqual([['ibkr', 30_000 * 3 / rows[0].days], ['schwab', 10_000 * 3 / rows[1].days]]);
        expect(rows.every((r) => r.status === 'running')).toBe(true);
    });

    it('ledger entries become cash movements', () => {
        expect(cashEntries([
            { account: 'schwab', kind: 'fill', date: '2026-11-03', amountCents: -10_000, qty: 2, symbol: 'QQQI' },
            { account: 'schwab', kind: 'fill', date: '2026-11-04', amountCents: 10_000, qty: -2, symbol: 'QQQI' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-11-02', amountCents: 50_000, type: 'deposit' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-11-05', amountCents: -50_000, type: 'deposit' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-11-06', amountCents: 900, type: 'distribution', symbol: 'QQQI' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-11-06', amountCents: -270, type: 'other', symbol: 'QQQI', action: 'NRA Tax Adj' },
        ]).map((x) => x.kind)).toEqual(['buy', 'other', 'deposit', 'other', 'distribution', 'other']);
    });
});
