import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';

const h = vi.hoisted(() => ({ updates: [] as unknown[], events: [] as Record<string, unknown>[], stored: {} as Record<string, string> }));
vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: async () => 'u1', requireUserIdForRead: async () => 'u1' }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/database/mongoose', () => ({ connectToDatabase: async () => ({}) }));
vi.mock('@/database/models/order-settings.model', () => ({ orderSettingsModel: () => ({ updateOne: async (...a: unknown[]) => { h.updates.push(a); } }) }));
vi.mock('@/database/models/behavior-event.model', () => ({ behaviorEventModel: () => ({ create: async (r: Record<string, unknown>) => { h.events.push(r); } }) }));
vi.mock('@/lib/plan-schedule', () => ({ readPlanSchedule: async () => ({ funding: [], closed: new Set() }) }));
vi.mock('@/lib/boundary-store', () => ({ readBoundaryChoices: async () => ({ ...h.stored }) }));
vi.mock('@/lib/rate-limit', () => ({ isRateLimited: async () => false }));

import { boundaryWeek, buyDates, currentCycle } from '@/lib/nyse-calendar';
import { boundaryLocked, boundaryOf, boundaryWeeks, orderCycle, withMerges, type BoundaryChoices } from '@/lib/boundary';
import { monthlyPlan } from '@/lib/order-calc';
import { buyInfoFor, markFor, NO_EXTRAS } from '@/lib/calendar/month';
import { isOffPlanFill } from '@/lib/behavior';
import { planBuyDates } from '@/lib/plan-dates';
import { auditBoundaryWeeks, MIN_BOUNDARY_WEEKS } from '@/lib/ledger/boundary-audit';
import { setBoundaryChoice } from '@/lib/actions/boundary.actions';

const none = new Set<string>();
const month: Record<string, number> = { '2027-01': 500_00, '2027-02': 400_00 };
const planFor = (key: string, dates: string[]) => monthlyPlan(month[key] ?? 0, dates, 0);
const merged: BoundaryChoices = { '2027-02-08': 'merge' };
afterEach(() => { vi.useRealTimers(); h.updates = []; h.events = []; h.stored = {}; });

describe('boundary weeks (R17)', () => {
    it('finds the weeks where a cycle\'s last buy and the next d1 meet, with the 8th as funding day (B43)', () => {
        expect(boundaryOf('2027-02-08', none, [])).toMatchObject({ last: '2027-02-08', d1: '2027-02-09' });
        expect(boundaryOf('2027-02-09', none, [])).toMatchObject({ last: '2027-02-08', d1: '2027-02-09' });
        expect(boundaryOf('2027-03-08', none, [])).toMatchObject({ last: '2027-03-08', d1: '2027-03-09' });
        expect(boundaryOf('2027-04-05', none, [])).toMatchObject({ last: '2027-04-05', d1: '2027-04-09' });
        // 2027-08-02 (July's last) and 2027-08-09 (August's d1) are in different weeks
        expect(buyDates(2027, 7).at(-1)).toBe('2027-08-02');
        expect(buyDates(2027, 8)[0]).toBe('2027-08-09');
        expect(boundaryWeek(buyDates(2027, 7), '2027-08-09')).toBeNull();
        expect(boundaryOf('2027-08-02', none, [])).toBeNull();
        expect(boundaryOf('2027-01-25', none, [])).toBeNull(); // a middle buy
        // README: 15 of the 24 months of 2027–2028 have one
        const weeks = boundaryWeeks(planBuyDates('2028-12-31', { funding: [], closed: none }), none, [], '2029-01-31').filter((b) => b.lastCycle.key >= '2027-01' && b.lastCycle.key <= '2028-12'); // by the cycle the last buy ends
        expect(weeks).toHaveLength(15);
    });

    it('defaults to split; the control shows no price, change or advice, and reads no market data (B44)', async () => {
        const { default: BoundaryChoice } = await import('@/components/calculator/BoundaryChoice');
        for (const locale of ['zh', 'en'] as const) {
            const messages = JSON.parse(readFileSync(join(process.cwd(), `messages/${locale}.json`), 'utf8'));
            const html = renderToString(
                <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Singapore">
                    <BoundaryChoice last="Mon, Feb 8" d1="Tue, Feb 9" lastLabel="January's last buy $100" d1Label="February's first buy $80"
                        choice="split" locked={false} lockAt="Feb 8 22:30" busy={false} onChoose={() => {}} />
                </NextIntlClientProvider>,
            );
            expect(html).toMatch(/aria-checked="true"[^>]*>[^<]*(分开下|separately)/);
            expect(html).not.toMatch(/%|\d+\.\d{2}|建议|推荐|涨|跌|recommend|suggest|cheaper|dip|rally|price/i);
        }
        // The choice's code never imports a price, quote, bar or indicator module
        for (const f of ['lib/boundary.ts', 'lib/boundary-store.ts', 'lib/actions/boundary.actions.ts', 'components/calculator/BoundaryChoice.tsx']) {
            const src = readFileSync(f, 'utf8');
            const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
            expect(imports.filter((i) => /market|tiingo|finnhub|quote|reference|base-rates|order-live|bars|price|audit/i.test(i)), f).toEqual([]);
        }
        // and the card falls back to split for a week with no stored choice
        expect(readFileSync('components/calculator/Calculator.tsx', 'utf8')).toContain("choice={choices[boundary.last] ?? 'split'}");
    });

    it('merging: no order on last, "merged" on the calendar, d1 carries both amounts, d1 fills are in plan (B45)', () => {
        const plan = withMerges(planFor, none, [], merged);
        const jan = buyDates(2027, 1);
        const feb = buyDates(2027, 2);
        expect(plan('2027-01', jan)['2027-02-08']).toMatchObject({ amount: 0, into: '2027-02-09' });
        expect(plan('2027-02', feb)['2027-02-09']).toMatchObject({ amount: 100_00 + 80_00, from: '2027-02-08' }); // $500/5 + $400/5
        // untouched without the merge
        expect(withMerges(planFor, none, [], {})('2027-02', feb)['2027-02-09'].amount).toBe(80_00);
        const info = buyInfoFor('2027-02-08', none, [], plan);
        expect(info).toMatchObject({ skip: true, into: '2027-02-09' });
        expect(markFor('2027-02-08', none, info, NO_EXTRAS)).toBe('merged');
        expect(buyInfoFor('2027-02-09', none, [], plan)).toMatchObject({ skip: false, amount: 180_00, from: '2027-02-08' });
        // the order card and Overview move on to d1
        expect(orderCycle('2027-02-06', none, [], merged)).toMatchObject({ key: '2027-02', next: '2027-02-09' });
        expect(orderCycle('2027-02-06', none, [], {})).toMatchObject({ key: '2027-01', next: '2027-02-08' });
        expect(currentCycle('2027-02-06', none, [])?.next).toBe('2027-02-08');
        // a fill on d1 is in plan
        const dates = planBuyDates('2027-03-31', { funding: [], closed: none });
        expect(isOffPlanFill({ id: 'f', date: '2027-02-09', symbol: 'QQQI', qty: 3 }, dates, ['QQQI'])).toBe(false);
    });

    it('locks at the New York open on the last buy date, and records each choice (B45)', async () => {
        expect(boundaryLocked('2027-02-08', new Date('2027-02-08T14:29:59Z'))).toBe(false); // 09:29:59 EST
        expect(boundaryLocked('2027-02-08', new Date('2027-02-08T14:30:00Z'))).toBe(true);
        vi.useFakeTimers({ now: new Date('2027-02-06T03:00:00Z'), toFake: ['Date'] });
        await expect(setBoundaryChoice('2027-02-08', 'merge')).resolves.toEqual({ ok: true });
        expect(h.updates[0]).toEqual([{ userId: 'u1' }, expect.objectContaining({ $set: { 'boundary.2027-02-08': { choice: 'merge', at: new Date('2027-02-06T03:00:00Z') } } }), { upsert: true }]);
        expect(h.events[0]).toMatchObject({ type: 'boundary_choice', date: '2027-02-08', data: { last: '2027-02-08', d1: '2027-02-09', choice: 'merge' } });
        await expect(setBoundaryChoice('2027-02-09', 'merge')).resolves.toEqual({ ok: false, error: 'notBoundary' });
        await expect(setBoundaryChoice('2027-01-25', 'merge')).resolves.toEqual({ ok: false, error: 'notBoundary' });
        await expect(setBoundaryChoice('2027-02-08', 'later' as never)).resolves.toEqual({ ok: false, error: 'invalid' });
        // the same choice again writes nothing and records no second event (review)
        h.stored = { '2027-02-08': 'merge' };
        await expect(setBoundaryChoice('2027-02-08', 'merge')).resolves.toEqual({ ok: true });
        expect(h.updates).toHaveLength(1);
        vi.setSystemTime(new Date('2027-02-08T14:31:00Z'));
        await expect(setBoundaryChoice('2027-02-08', 'split')).resolves.toEqual({ ok: false, error: 'locked' });
        expect(h.events).toHaveLength(1);
    });

    it('reviews each week afterwards, and only lists data under 12 weeks', () => {
        // a falling then flat series: Feb 8 close 100, Feb 9 close 98, lows 1% under the close
        const dates = ['2027-02-08', '2027-02-09', ...Array.from({ length: 25 }, (_, i) => `2027-03-${String(i + 1).padStart(2, '0')}`)];
        const closes = [100, 98, ...Array.from({ length: 25 }, () => 97)];
        const bars = dates.map((date, i) => ({ date, close: closes[i], low: closes[i] * 0.99 }));
        const a = auditBoundaryWeeks([{ last: '2027-02-08', d1: '2027-02-09', symbol: 'QQQI', choice: 'merge', lastAmount: 100_00, d1Amount: 100_00 }], { QQQI: bars });
        expect(a.n).toBe(1);
        expect(a.diff21).toBeNull(); // fewer than 12 weeks: no conclusion
        expect(MIN_BOUNDARY_WEEKS).toBe(12);
        const w = a.weeks[0];
        expect(w.merged![5]).toBeCloseTo(97 * 0.99 / 98 - 1, 6);
        expect(w.split![5]).toBeCloseTo(0.5 * (97 * 0.99 / 100 - 1) + 0.5 * (97 * 0.99 / 98 - 1), 6);
    });
});
