import { describe, expect, it } from 'vitest';
import { DEFAULT_ORDER_SETTINGS, hasUserInput, marketOpenAt, prefillAmount, sanitizeOrderSettings, weekBuyDate } from '@/lib/order-settings';
import { buyDates } from '@/lib/nyse-calendar';

const DEC = { key: '2026-12', year: 2026, month: 12, dates: buyDates(2026, 12) };
const JAN = { key: '2027-01', year: 2027, month: 1, dates: buyDates(2027, 1) };

describe('order settings on the server (R12)', () => {
    it('keeps what a browser typed and drops anything malformed (B31)', () => {
        const raw = {
            month: { '2026-12': '1500', '2027-01': '1500.5', bad: '9', '2027-02': '12abc' },
            over: { '2027-01-04': '23.10', '2027-1-4': '5' },
            sym: 'QQQI', manual: { QQQI: '51.20', 'qqqi!': '1' }, plan: 'ladder', mode: 'other',
            closed: ['2026-12-24', 'x', '2026-12-24'], recent: ['VOO', 'bad sym', 'JEPQ'], extra: 'ignored',
        };
        const s = sanitizeOrderSettings(raw);
        expect(s).toEqual({
            month: { '2026-12': '1500', '2027-01': '1500.5' }, over: { '2027-01-04': '23.10' }, sym: 'QQQI', manual: { QQQI: '51.20' },
            plan: 'ladder', mode: 'whole', closed: ['2026-12-24'], recent: ['VOO', 'JEPQ'],
        });
        expect(sanitizeOrderSettings(JSON.parse(JSON.stringify(s)))).toEqual(s); // what the server stores reads back the same
        expect(sanitizeOrderSettings(null)).toEqual(DEFAULT_ORDER_SETTINGS);
        expect(hasUserInput(DEFAULT_ORDER_SETTINGS)).toBe(false);
        expect(hasUserInput(s)).toBe(true);
    });

    it('prefills last month, or this cycle’s Schwab deposits with their dates (B32)', () => {
        expect(prefillAmount(JAN, { '2026-12': '1500' }, [])).toEqual({ amount: '1500', source: 'previous' });
        const deposits = [{ date: '2027-01-08', amountCents: 160000 }, { date: '2026-12-08', amountCents: 150000 }, { date: '2027-01-09', amountCents: 2500 }];
        expect(prefillAmount(JAN, { '2026-12': '1500' }, deposits)).toEqual({ amount: '1625.00', source: 'deposit', dates: ['2027-01-08', '2027-01-09'] });
        expect(prefillAmount(JAN, { '2026-12': '1500', '2027-01': '1600' }, deposits)).toBeNull(); // already confirmed
        expect(prefillAmount(DEC, {}, [])).toBeNull();
    });

    it('finds this week’s buy, also after it has passed (B33)', () => {
        expect(weekBuyDate('2026-12-07')).toBe('2026-12-09'); // Monday: Wednesday's buy is ahead
        expect(weekBuyDate('2026-12-11')).toBe('2026-12-09'); // Friday: the buy this week was Wednesday
        expect(weekBuyDate('2026-12-13')).toBe('2026-12-09'); // Sunday: still that week, time to import the fill
        expect(weekBuyDate('2026-12-14')).toBe('2026-12-14');
        expect(weekBuyDate('2026-12-15')).toBe('2026-12-14');
    });

    it('says when to place the order in Singapore time (B34)', () => {
        expect(marketOpenAt('2026-12-09')).toEqual({ date: '2026-12-09', time: '22:30', summer: false });
        expect(marketOpenAt('2027-03-15')).toEqual({ date: '2027-03-15', time: '21:30', summer: true });
        expect(marketOpenAt('2027-03-12')).toMatchObject({ time: '22:30', summer: false }); // the Friday before DST
    });
});
