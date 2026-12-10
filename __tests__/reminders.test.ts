import { describe, expect, it } from 'vitest';
import { cardGate, cashShort, importState, ladderSweep, lastTradingDayOfWeek, orderingBuyDates, stockShare, tradingDaysBetween, unfilledBuy } from '@/lib/reminders';
import { buyDates } from '@/lib/nyse-calendar';

const dec = buyDates(2026, 12); // 12/9, 12/14, 12/21, 12/28, 1/4

describe('not filled (R39, B126)', () => {
    it('shows on the second trading day after the buy date, not on the first, and not once a fill is in', () => {
        expect(dec.slice(0, 2)).toEqual(['2026-12-09', '2026-12-14']);
        expect(unfilledBuy({ buyDates: dec, fillDates: [], today: '2026-12-15' })).toBeNull(); // Tue: day 1 after 12/14
        expect(unfilledBuy({ buyDates: dec, fillDates: [], today: '2026-12-16' })).toEqual({ date: '2026-12-14', next: '2026-12-21' });
        expect(unfilledBuy({ buyDates: dec, fillDates: ['2026-12-15'], today: '2026-12-16' })).toBeNull();
        // a fill before the buy date, or from the next window, doesn't count
        expect(unfilledBuy({ buyDates: dec, fillDates: ['2026-12-11'], today: '2026-12-17' })).toEqual({ date: '2026-12-14', next: '2026-12-21' });
        // the next buy date covers it
        expect(unfilledBuy({ buyDates: dec, fillDates: [], today: '2026-12-21' })).toBeNull();
    });

    it('holidays do not count as trading days', () => {
        // 12/21 buy; 12/24 is a normal session, 12/25 Christmas: Tue 12/22 = day 1, Wed 12/23 = day 2
        expect(tradingDaysBetween('2026-12-21', '2026-12-22')).toBe(1);
        expect(unfilledBuy({ buyDates: dec, fillDates: [], today: '2026-12-23' })).toEqual({ date: '2026-12-21', next: '2026-12-28' });
        // 12/28 buy: 12/29 day 1, 12/30 day 2 … and 1/1 is a holiday: Thu 12/31 → day 3, Fri 1/1 closed
        expect(tradingDaysBetween('2026-12-28', '2027-01-01')).toBe(3);
        // an extra closed day (R12) also doesn't count
        expect(unfilledBuy({ buyDates: dec, fillDates: [], today: '2026-12-16', closed: new Set(['2026-12-15']) })).toBeNull();
    });
});

describe('ladder sweep (R39, B127)', () => {
    const base = { ladder: true, weekBuyDate: '2026-12-14', weekAmountCents: 25_000, filledCents: 12_500 };
    it('before Friday’s open: re-buy the week’s amount less what filled; never with the ladder off', () => {
        expect(lastTradingDayOfWeek('2026-12-14')).toBe('2026-12-18');
        expect(ladderSweep({ ...base, today: '2026-12-18', minutesNY: 8 * 60 })).toEqual({ remainingCents: 12_500 });
        expect(ladderSweep({ ...base, today: '2026-12-18', minutesNY: 10 * 60 })).toBeNull();
        expect(ladderSweep({ ...base, today: '2026-12-17', minutesNY: 8 * 60 })).toBeNull();
        expect(ladderSweep({ ...base, ladder: false, today: '2026-12-18', minutesNY: 8 * 60 })).toBeNull();
        expect(ladderSweep({ ...base, filledCents: 25_000, today: '2026-12-18', minutesNY: 8 * 60 })).toBeNull();
    });
    it('a holiday Friday moves it to Thursday', () => {
        expect(lastTradingDayOfWeek('2026-12-21')).toBe('2026-12-24'); // 12/25 closed
        expect(ladderSweep({ ...base, weekBuyDate: '2026-12-21', today: '2026-12-24', minutesNY: 9 * 60 })).toEqual({ remainingCents: 12_500 });
    });
});

describe('stock share vs reference (R39, B128)', () => {
    it('S = 300, T = 1,000, s = 20%, m = 500: 10 points over, 1 month of ETF-only buying', () => {
        const r = stockShare(300, 1000, 0.2, 500)!;
        expect(r.share).toBeCloseTo(0.3, 12);
        expect(r.deviation).toBeCloseTo(0.1, 12);
        expect(r).toMatchObject({ alert: true, direction: 'etf', months: 1 });
    });
    it('too little stock: stock-only months; within 5 points: no alert', () => {
        // S = 50, T = 1000, s = 0.2: ceil((200 − 50) / (0.8 × 100)) = ceil(1.875) = 2
        expect(stockShare(50, 1000, 0.2, 100)).toMatchObject({ alert: true, direction: 'stock', months: 2 });
        expect(stockShare(240, 1000, 0.2, 500)).toMatchObject({ alert: false, months: null });
        expect(stockShare(250, 1000, 0.2, 500)!.alert).toBe(false); // exactly 5 points
        expect(stockShare(0, 0, 0.2, 500)).toBeNull();
    });
});

describe('35 days without an import (R39, B129)', () => {
    it('36 days hides the order, 35 days is fine, never imported keeps the typed-amount card', () => {
        expect(importState('2026-11-04', '2026-12-10')).toEqual({ state: 'stale', days: 36 });
        expect(importState('2026-11-05', '2026-12-10')).toEqual({ state: 'ok', days: 35 });
        expect(importState(null, '2026-12-10')).toEqual({ state: 'never', days: null });
    });
});

describe('cash short (R39, B130)', () => {
    it('one cent over the ledger cash is short; unknown cash never blocks', () => {
        expect(cashShort(25_001, 25_000)).toBe(true);
        expect(cashShort(25_000, 25_000)).toBe(false);
        expect(cashShort(25_001, null)).toBe(false);
    });
});

describe('card guards (R39, B129, B130)', () => {
    it('36 days since the last import: no limit or quantity, with the reason; 35 days: normal', () => {
        expect(importState('2026-11-04', '2026-12-10')).toEqual({ state: 'stale', days: 36 });
        expect(cardGate({ importState: importState('2026-11-04', '2026-12-10'), reservedCents: 100, cashCents: 1_000_000 })).toEqual({ kind: 'import_stale', days: 36 });
        expect(importState('2026-11-05', '2026-12-10')).toEqual({ state: 'ok', days: 35 });
        expect(cardGate({ importState: importState('2026-11-05', '2026-12-10'), reservedCents: 100, cashCents: 1_000_000 })).toBeNull();
        // never imported: the card keeps working from the typed amount
        expect(cardGate({ importState: importState(null, '2026-12-10'), reservedCents: 100, cashCents: null })).toBeNull();
    });
    it('frozen total one cent over the ledger cash: flagged (no copy buttons); equal: fine; unknown cash never blocks', () => {
        const ok = importState('2026-12-01', '2026-12-10');
        expect(cardGate({ importState: ok, reservedCents: 50_001, cashCents: 50_000 })).toEqual({ kind: 'cash_short', reservedCents: 50_001, cashCents: 50_000 });
        expect(cardGate({ importState: ok, reservedCents: 50_000, cashCents: 50_000 })).toBeNull();
        expect(cardGate({ importState: ok, reservedCents: 50_001, cashCents: null })).toBeNull();
        expect(cashShort(1, 0)).toBe(true);
    });
});

describe('ordering buy dates (R17 merges)', () => {
    it('a merged last buy orders nothing, so its fill window runs on to d1', () => {
        // January's last buy 2/8 and February's d1 2/9 share a week
        const all = orderingBuyDates('2027-02-03', new Set(), [], {});
        expect(all).toEqual(expect.arrayContaining(['2027-02-01', '2027-02-08', '2027-02-09']));
        const merged = orderingBuyDates('2027-02-03', new Set(), [], { '2027-02-08': 'merge' });
        expect(merged).not.toContain('2027-02-08');
        expect(merged).toContain('2027-02-09');
        // nothing filled since 2/1, today 2/11: the not-filled reminder is about d1 (2/9), never the merged 2/8
        expect(unfilledBuy({ buyDates: merged, fillDates: ['2027-02-02'], today: '2027-02-11' })).toEqual({ date: '2027-02-09', next: '2027-02-16' });
    });
});
