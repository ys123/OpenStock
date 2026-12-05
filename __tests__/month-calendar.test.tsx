import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { buyInfoFor, buyWeekEnd, markFor, monthCells, NO_EXTRAS, safeUrl, type CalendarExtras } from '@/lib/calendar/month';
import { monthlyPlan } from '@/lib/order-calc';
import { cycleOfDate, holidayOn } from '@/lib/nyse-calendar';

vi.mock('@/lib/actions/calendar.actions', () => ({ getCalendarExtras: vi.fn(async () => ({ ex: {}, events: {}, filled: {} })) }));

const closed = new Set<string>();
// $2,000 in December, $2,000 in January; a $50 share: every buy date gets money
const amounts: Record<string, number> = { '2026-12': 200_000, '2027-01': 200_000 };
const planFor = (key: string, dates: string[]) => monthlyPlan(amounts[key] ?? 0, dates, 5_100);
const info = (s: string) => buyInfoFor(s, closed, undefined, planFor);

describe('month calendar (R8)', () => {
    it('shows the same buy days and amounts as the order card (B12)', () => {
        const buys = (y: number, m: number) => monthCells(y, m).dates.flatMap((s) => {
            const b = info(s);
            return b && !b.skip ? [`${s} ${b.index}/${b.count} ${b.amount}`] : [];
        });
        expect([...buys(2026, 12), ...buys(2027, 1)]).toMatchInlineSnapshot(`
          [
            "2026-12-09 1/5 40000",
            "2026-12-14 2/5 40000",
            "2026-12-21 3/5 40000",
            "2026-12-28 4/5 40000",
            "2027-01-04 5/5 40000",
            "2027-01-11 1/5 40000",
            "2027-01-19 2/5 40000",
            "2027-01-25 3/5 40000",
          ]
        `);
        // The card's own plan for the cycle: monthlyPlan over cycleOfDate's dates, with the same inputs
        const cycle = cycleOfDate('2026-12-09', closed)!;
        const card = monthlyPlan(200_000, cycle.dates, 5_100);
        for (const [date, p] of Object.entries(card)) expect(info(date)).toEqual({ skip: false, month: 12, index: p.index, count: p.count, amount: p.amount });
    });

    it('marks 2026-12-25 and 2027-01-01 closed, never a buy day (B13)', () => {
        for (const s of ['2026-12-25', '2027-01-01']) {
            expect(holidayOn(s)).not.toBeNull();
            expect(info(s)).toBeNull();
            expect(markFor(s, closed, info(s), NO_EXTRAS)).toBe('closed');
        }
    });

    it('shows one marker a day: closed, then buy, then event, then ex-dividend (B14)', () => {
        const x: CalendarExtras = {
            ex: { '2026-12-14': ['QQQI'], '2026-12-22': ['QQQI'] },
            events: { '2026-12-14': [{ type: 'earnings', symbol: 'NVDA', quote: 'q', url: 'https://example.com' }], '2026-12-23': [{ type: 'earnings', symbol: 'NVDA', quote: 'q', url: 'https://example.com' }] },
            filled: {},
        };
        expect(markFor('2026-12-14', closed, info('2026-12-14'), x)).toBe('buy');
        expect(markFor('2026-12-23', closed, info('2026-12-23'), x)).toBe('event');
        expect(markFor('2026-12-22', closed, info('2026-12-22'), x)).toBe('ex');
        expect(markFor('2026-12-24', closed, info('2026-12-24'), x)).toBeNull();
        expect(safeUrl('javascript:alert(1)')).toBeNull();
        expect(safeUrl('https://www.sec.gov/x')).toBe('https://www.sec.gov/x');
    });

    it('counts a fill in the buy week as that buy (B15)', () => {
        expect(buyWeekEnd('2026-12-09')).toBe('2026-12-14'); // Wednesday → next Monday
        expect(buyWeekEnd('2026-12-14')).toBe('2026-12-21');
    });

    it('renders a Monday-first grid with closures and buy days, no prices (B13, B16)', async () => {
        const { default: MonthCalendar } = await import('@/components/calendar/MonthCalendar');
        const messages = JSON.parse(readFileSync(join(process.cwd(), 'messages/zh.json'), 'utf8'));
        const fmt = (s: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Date(`${s}T00:00:00Z`).toLocaleDateString('zh', { ...opts, timeZone: 'UTC' });
        const html = renderToString(
            <NextIntlClientProvider locale="zh" messages={messages} timeZone="UTC">
                <MonthCalendar today="2026-12-05" next="2026-12-09" closed={closed} buyInfo={info} noteFor={() => ''} fmt={fmt} />
            </NextIntlClientProvider>,
        );
        expect(html).toContain('data-date="2026-12-25" data-mark="closed"');
        expect(html).toContain('data-date="2026-12-09" data-mark="buy"');
        expect(monthCells(2026, 12).lead).toBe(1); // 1 December 2026 is a Tuesday
        expect(html).not.toMatch(/\d+\.\d{2}/); // plan amounts are whole dollars; no quote, change or forecast is shown
    });
});
