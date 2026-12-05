import { describe, it, expect } from 'vitest';
import V from './fixtures/order-calc-vectors.json';
import { capOf, ladderFor, markupFromGaps, monthlyPlan, orderFor, orderLine, amountFromCash } from '@/lib/order-calc';
import { buyDates, nyseHolidays, isTradingDay, currentCycle, type FundingSchedule } from '@/lib/nyse-calendar';

// The handoff's vectors used "on or after the 10th", which is a funding day of 9 (R9 made the default 8)
const TENTH: FundingSchedule = [{ from: '2026-12', day: 9 }];

// Every case of the handoff's calculator/test-vectors.json (dollars there, cents here).
const c = (usd: number) => Math.round(usd * 100);

describe('orderFor · whole shares', () => {
    for (const v of V.orderFor_whole) {
        it(`$${v.C} @ ${v.P}, +${v.mk * 100}%`, () => {
            const o = orderFor(c(v.C), c(v.P), 'whole', v.mk);
            const e = v.expect as Record<string, unknown>;
            if (e.ok === false) return expect(o).toMatchObject({ ok: false, reason: e.reason });
            if (!o.ok || o.mode !== 'whole') throw new Error('expected an order');
            expect(o.n).toBe(e.n);
            expect(o.L).toBe(c(e.L as number));
            if ('reserved' in e) expect(o.reserved).toBe(c(e.reserved as number));
            if ('tight' in e) expect(o.tight).toBe(e.tight);
        });
    }
});

describe('orderFor · fractional shares', () => {
    for (const v of V.orderFor_frac) {
        it(`$${v.C} @ ${v.P} is under 1 share`, () => expect(orderFor(c(v.C), c(v.P), 'frac', v.mk)).toMatchObject({ ok: false, reason: v.expect.reason }));
    }
    it('§11: $500 at limit 48.83 → 10.23 shares; $100 → 2.04', () => {
        const P = 4859; // 48.59 × 1.005 = 48.83
        expect(capOf(P, 0.005)).toBe(4883);
        expect(orderFor(50000, P, 'frac', 0.005)).toMatchObject({ qh: 1023 });
        expect(orderFor(50000, P, 'whole', 0.005)).toMatchObject({ n: 10 });
        expect(orderFor(10000, P, 'frac', 0.005)).toMatchObject({ qh: 204 });
        expect(orderFor(10000, P, 'whole', 0.005)).toMatchObject({ n: 2 });
        expect(capOf(5000, 0.005)).toBe(5025);
    });
});

describe('ladderFor · fractional', () => {
    it('$250 @ 50.10 → three legs', () => {
        const l = ladderFor(25000, 5010, 'frac', 0.005);
        expect(l.fallback).toBe(false);
        expect(l.legs.map((o) => (o.ok && o.mode === 'frac' ? [o.qh / 100, o.L / 100] : null))).toEqual(
            (V.ladder_frac[0].expect as { q: number; L: number }[]).map((e) => [e.q, e.L]),
        );
    });
    it('$100 @ 50.10 → falls back to one order', () => {
        const l = ladderFor(10000, 5010, 'frac', 0.005);
        const e = (V.ladder_frac[1].expect as { single: { q: number; L: number } }).single;
        expect(l.fallback).toBe(true);
        expect(l.legs).toHaveLength(1);
        expect(l.legs[0]).toMatchObject({ ok: true, qh: Math.round(e.q * 100), L: c(e.L) });
    });
});

describe('monthlyPlan', () => {
    const { P, mk, cycle, cases } = V.monthly_plan;
    for (const v of cases) {
        it(`$${v.M}`, () => {
            const plan = monthlyPlan(c(v.M), cycle, capOf(c(P), mk));
            expect(Object.fromEntries(Object.entries(plan).map(([d, b]) => [d, b.amount / 100]))).toEqual(v.expect);
        });
    }
    it('$1000: first buy is 3 shares @ 50.35, reserving 151.05', () => {
        const first = monthlyPlan(100000, V.monthly_plan.cycle, capOf(5010, 0.005))['2026-12-10'];
        expect(orderFor(first.amount, 5010, 'whole', 0.005)).toMatchObject({ n: 3, L: 5035, reserved: 15105 });
    });
    it('puts the odd cents on the last buy', () => {
        const plan = Object.values(monthlyPlan(100001, V.monthly_plan.cycle, 0));
        expect(plan.map((b) => b.amount)).toEqual([20000, 20000, 20000, 20000, 20001]);
    });
});

describe('markup', () => {
    it('QQQI p95 gap 1.595% → 1.5% (the cap), limit 50.85', () => {
        const { p95_gap, expect_mk, close, expect_limit } = V.markup.case;
        const gaps = [0.02, ...Array(56).fill(0.001), p95_gap, 0.02, 0.02]; // sorted index floor(0.95 × 59) = 56
        const sorted = [...gaps].sort((a, b) => a - b);
        expect(sorted[Math.floor(0.95 * 59)]).toBe(p95_gap);
        expect(markupFromGaps(gaps)).toBe(expect_mk);
        expect(capOf(c(close), expect_mk)).toBe(c(expect_limit));
    });
    it('rounds up to 0.1% and clamps to 0.3%–1.5%', () => {
        expect(markupFromGaps(Array(30).fill(0.0041))).toBe(0.005);
        expect(markupFromGaps(Array(30).fill(0.0001))).toBe(0.003);
        expect(markupFromGaps(Array(30).fill(0.05))).toBe(0.015);
    });
    it('uses 0.5% with fewer than 20 gaps', () => expect(markupFromGaps(Array(19).fill(0.01))).toBe(0.005));
});

describe('NYSE calendar', () => {
    for (const [cycle, dates] of Object.entries(V.buy_dates).filter(([k]) => !k.startsWith('_'))) {
        it(`buy dates ${cycle}`, () => {
            const [y, m] = cycle.split('-').map(Number);
            expect(buyDates(y, m, undefined, TENTH)).toEqual(dates);
        });
    }
    for (const [year, days] of Object.entries(V.nyse_holidays)) {
        it(`holidays ${year}`, () => expect(Object.keys(nyseHolidays(Number(year))).filter((d) => d.startsWith(year)).sort()).toEqual(days));
    }
    it('starts with the 2026-12 cycle', () => expect(buyDates(2026, 11)).toEqual([]));
    it('an extra closure moves the buy to the next trading day', () => {
        expect(buyDates(2026, 12, new Set(['2026-12-14']), TENTH)).toEqual(['2026-12-10', '2026-12-15', '2026-12-21', '2026-12-28', '2027-01-04']);
        expect(isTradingDay('2026-12-14', new Set(['2026-12-14']))).toBe(false);
    });
    it('finds the next buy', () => {
        expect(currentCycle('2026-12-04', undefined, TENTH)).toMatchObject({ key: '2026-12', next: '2026-12-10' });
        expect(currentCycle('2027-01-05', undefined, TENTH)).toMatchObject({ key: '2027-01', next: '2027-01-11' });
        expect(currentCycle('2026-12-04')).toMatchObject({ key: '2026-12', next: '2026-12-09' });
    });
});

describe('helpers', () => {
    it('remaining cash ÷ remaining buys', () => {
        expect(amountFromCash(60000, 3)).toBe(20000);
        expect(amountFromCash(4895, 1)).toBe(4895);
    });
    it('order line', () => {
        const o = orderFor(20000, 5010, 'whole', 0.005);
        if (!o.ok) throw new Error();
        expect(orderLine('QQQI', o, 'Day')).toBe('Buy QQQI 3 Shares Limit 50.35 Day');
    });
});

import { referenceFromBars } from '@/lib/market/reference';
import { assessFreshness } from '@/lib/market/freshness';
describe('reference close', () => {
    const fresh = assessFreshness('2026-12-02', new Date('2026-12-03T12:00:00Z'));
    const bars = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, open: 50.05, close: 50 }))
        .concat([{ date: '2026-12-01', open: 50.1, close: 50.1 }, { date: '2026-12-02', open: 50, close: 49.75 }]);
    it('skips the bar still forming during the session', () => {
        const during = new Date('2026-12-02T18:00:00Z'); // 13:00 New York
        expect(referenceFromBars('QQQI', bars, fresh, during)).toMatchObject({ date: '2026-12-01', closeCents: 5010 });
        const after = new Date('2026-12-02T21:10:00Z');  // 16:10 New York
        expect(referenceFromBars('QQQI', bars, fresh, after)).toMatchObject({ date: '2026-12-02', closeCents: 4975 });
    });
    it('computes the markup from the gaps', () => {
        expect(referenceFromBars('QQQI', bars, fresh, new Date('2026-12-03T12:00:00Z'))).toMatchObject({ markup: 0.003, gaps: 31 });
    });
});
