import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    averageCost, investedCost, mentionsPrice, needsReview, perBuyCents, positionCapCents, stockStatus, upcomingStockBuys,
    validStockPlan, validateReason, type HoldingEvent, type PlanFill, type StockPlan,
} from '@/lib/stock-plan';
import { markupFromGaps, stockMarkup, NEW_LISTING_MARKUP, STOCK_MARKUP_MAX, STOCK_MARKUP_MIN } from '@/lib/order-calc';
import { DEFAULT_POLICY, effectiveAtFor, policyDiff, stockPlanAt, validatePolicy, type PolicySettings, type PolicyVersion } from '@/lib/policy';

// R26 (B65-B72): the stock side
const plan: StockPlan = { symbol: 'NVDA', lossBudgetCents: 1000_00, totalBuys: 8, startWeek: '2026-12-07' };
const buy = (date: string, cents: number, qty = 1): PlanFill => ({ date, qty, amountCents: -cents });
const ev = (type: HoldingEvent['type'], date: string): HoldingEvent => ({ type, date, quote: 'quoted text', url: 'https://www.sec.gov/x' });

describe('plan rules (B65, B66)', () => {
    it('no plan or no reason card: no order, only what to fill in', () => {
        expect(stockStatus({ plan: null, hasReason: false, today: '2026-12-07', fills: [], events: [] })).toEqual({ kind: 'needsSetup', missing: ['plan', 'reason'] });
        expect(stockStatus({ plan, hasReason: false, today: '2026-12-07', fills: [], events: [] })).toEqual({ kind: 'needsSetup', missing: ['reason'] });
        expect(stockStatus({ plan: null, hasReason: true, today: '2026-12-07', fills: [], events: [] })).toEqual({ kind: 'needsSetup', missing: ['plan'] });
    });

    it('budget $1,000: cap $2,000 at cost; each buy is cap ÷ buys, the last one only what is left', () => {
        expect(positionCapCents(plan)).toBe(2000_00);
        expect(perBuyCents(plan, 0)).toBe(250_00);
        expect(perBuyCents(plan, 1900_00)).toBe(100_00);
        expect(perBuyCents(plan, 2000_00)).toBe(0);
        const s = stockStatus({ plan, hasReason: true, today: '2026-12-09', fills: [buy('2026-12-01', 1900_00, 10)], events: [] });
        expect(s).toMatchObject({ kind: 'order', amountCents: 100_00, capCents: 2000_00, investedCents: 1900_00 });
        expect(stockStatus({ plan, hasReason: true, today: '2026-12-09', fills: [buy('2026-12-01', 2000_00, 10)], events: [] }))
            .toEqual({ kind: 'capReached', capCents: 2000_00, investedCents: 2000_00 });
    });

    it('a sell takes back its cost at the average, so the cap counts cost still invested', () => {
        expect(investedCost([buy('2026-12-01', 1000_00, 10), { date: '2026-12-02', qty: -5, amountCents: 600_00 }])).toBe(500_00);
        expect(averageCost([buy('2026-12-01', 1000_00, 10), buy('2026-12-02', 500_00, 10)])).toBe(75_00);
    });

    it('validates the plan: 4 to 12 buys, a budget, start week snapped to Monday', () => {
        expect(validStockPlan({ symbol: 'nvda', lossBudgetCents: 500_00, totalBuys: 8, startWeek: '2026-12-09' })).toEqual({ symbol: 'NVDA', lossBudgetCents: 500_00, totalBuys: 8, startWeek: '2026-12-07' });
        expect(validStockPlan({ ...plan, totalBuys: 3 })).toBeNull();
        expect(validStockPlan({ ...plan, totalBuys: 13 })).toBeNull();
        expect(validStockPlan({ ...plan, lossBudgetCents: 0 })).toBeNull();
    });
});

describe('one buy a week (B66)', () => {
    it('eight equal buys, each on the week first trading day (a Monday holiday moves it to Tuesday)', () => {
        const p: StockPlan = { ...plan, startWeek: '2027-01-04' };
        const s = stockStatus({ plan: p, hasReason: true, today: '2027-01-02', fills: [], events: [] });
        expect(s).toMatchObject({ kind: 'order', buyDate: '2027-01-04', index: 1, count: 8, amountCents: 250_00 });
        const days = upcomingStockBuys(s, p, []);
        expect(days).toEqual(['2027-01-04', '2027-01-11', '2027-01-19', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-16', '2027-02-22']);
    });

    it("this week's buy already filled: next order is next week; a skipped week is not made up", () => {
        const fills = [buy('2026-12-07', 250_00)];
        expect(stockStatus({ plan, hasReason: true, today: '2026-12-09', fills, events: [] })).toMatchObject({ kind: 'order', buyDate: '2026-12-14', index: 2 });
        // nothing bought in the start week: this week's order is still buy 1, one amount, no catch-up
        expect(stockStatus({ plan, hasReason: true, today: '2026-12-16', fills: [], events: [] })).toMatchObject({ kind: 'order', buyDate: '2026-12-16', index: 1, amountCents: 250_00 });
    });

    it('all buys done', () => {
        const fills = Array.from({ length: 8 }, (_, i) => buy(`2026-12-${String(7 + i).padStart(2, '0')}`, 100_00));
        expect(stockStatus({ plan, hasReason: true, today: '2026-12-21', fills, events: [] })).toEqual({ kind: 'done', count: 8 });
    });
});

describe('event weeks (B68)', () => {
    it('a confirmed lockup expiry holds the week and the batch moves on, with the quote', () => {
        const events = [ev('lockup_expiry', '2026-12-10')];
        const s = stockStatus({ plan, hasReason: true, today: '2026-12-07', fills: [], events });
        expect(s.kind).toBe('eventWeek');
        if (s.kind !== 'eventWeek') return;
        expect(s.week).toBe('2026-12-07');
        expect(s.events[0].quote).toBe('quoted text');
        expect(s.next).toMatchObject({ buyDate: '2026-12-14', index: 1 });
        expect(upcomingStockBuys(s, plan, events)[0]).toBe('2026-12-14');
        // index changes count too
        expect(stockStatus({ plan, hasReason: true, today: '2026-12-07', fills: [], events: [ev('index_add', '2026-12-08')] }).kind).toBe('eventWeek');
    });

    it('earnings and Form 4/144 never hold a week', () => {
        for (const type of ['earnings', 'form4', 'form144'] as HoldingEvent['type'][]) {
            expect(stockStatus({ plan, hasReason: true, today: '2026-12-07', fills: [], events: [ev(type, '2026-12-08')] }).kind).toBe('order');
        }
    });
});

describe('limit price (B67)', () => {
    const bars = (n: number, gap: number) => Array.from({ length: n }, (_, i) => ({ open: 100 * (1 + gap), close: 100, i }));
    it('listed under 60 sessions: a fixed +3%', () => {
        expect(stockMarkup(bars(59, 0.01))).toBe(NEW_LISTING_MARKUP);
    });
    it('stock clamp 0.3%-5%, ETF stays 0.3%-1.5%', () => {
        expect(stockMarkup(bars(80, 0.2))).toBe(STOCK_MARKUP_MAX);
        expect(stockMarkup(bars(80, 0))).toBe(STOCK_MARKUP_MIN);
        expect(stockMarkup(bars(80, 0.021))).toBeCloseTo(0.021, 6);
        expect(markupFromGaps(Array(60).fill(0.2))).toBe(0.015);
    });
});

describe('reason card (B69)', () => {
    const good = { why: 'Data-center demand is most of the revenue', invalidators: ['Data-center revenue shrinks two quarters in a row', 'The CEO leaves', 'A major customer moves to its own chips'], checklist: ['Has any of the three happened?'] };
    it('accepts facts', () => expect(validateReason(good).ok).toBe(true));
    it('rejects prices in the invalidators', () => {
        for (const s of ['跌到 100', '股价腰斩', 'below $100', 'if the share price drops to 90', '价格低于成本']) {
            expect(mentionsPrice(s)).toBe(true);
            const r = validateReason({ ...good, invalidators: [s, good.invalidators[1], good.invalidators[2]] });
            expect(r).toEqual({ ok: false, error: { field: 'invalidators', index: 0, error: 'price' } });
        }
    });
    it('needs three invalidators and a checklist', () => {
        expect(validateReason({ ...good, invalidators: ['a fact', 'another'] })).toMatchObject({ ok: false, error: { field: 'invalidators', index: 2 } });
        expect(validateReason({ ...good, checklist: [] })).toMatchObject({ ok: false, error: { field: 'checklist' } });
    });
});

describe('review trigger (B70)', () => {
    const fills = [buy('2026-11-02', 1000_00, 10)]; // average $100
    const now = new Date('2026-12-09T15:00:00Z');
    it('shows at 30% or more below average cost, once per 30 days', () => {
        expect(needsReview({ fills, closeCents: 69_00, lastReviewAt: null, now })?.drawdown).toBeCloseTo(-0.31, 6);
        expect(needsReview({ fills, closeCents: 71_00, lastReviewAt: null, now })).toBeNull();
        expect(needsReview({ fills, closeCents: 60_00, lastReviewAt: new Date('2026-11-20T00:00:00Z'), now })).toBeNull();
        expect(needsReview({ fills, closeCents: 60_00, lastReviewAt: new Date('2026-11-01T00:00:00Z'), now })).not.toBeNull();
        expect(needsReview({ fills: [], closeCents: 60_00, lastReviewAt: null, now })).toBeNull();
    });
});

describe('plan changes go through policy versions (B71)', () => {
    const base: PolicySettings = { ...DEFAULT_POLICY };
    const withPlan: PolicySettings = { ...base, stockPlans: [plan] };
    const v = (version: number, settings: PolicySettings, at: string): PolicyVersion => ({ version, settings, reason: 'why', createdAt: at, effectiveAt: at });
    it('a stock plan change waits out the cooling-off period', () => {
        const versions = [v(1, base, '2026-11-01T00:00:00Z')];
        const now = new Date('2026-12-09T12:00:00Z');
        expect(effectiveAtFor(versions, now, withPlan).toISOString()).toBe('2026-12-16T12:00:00.000Z');
        expect(policyDiff(base, withPlan)).toEqual([{ field: 'stockPlans', changes: [{ symbol: 'NVDA', from: null, to: plan }] }]);
        const both = [...versions, v(2, withPlan, '2026-12-16T12:00:00Z')];
        expect(stockPlanAt(both, now, 'NVDA')).toBeNull();
        expect(stockPlanAt(both, new Date('2026-12-17T00:00:00Z'), 'NVDA')).toEqual(plan);
    });
    it('a basket ETF cannot have a stock plan', () => {
        expect(validatePolicy({ ...base, stockPlans: [{ ...plan, symbol: 'QQQI' }] }, 'reason here')).toEqual({ ok: false, error: 'stockPlans' });
        expect(validatePolicy({ ...base, stockPlans: [plan, plan] }, 'reason here')).toEqual({ ok: false, error: 'stockPlans' });
        expect(validatePolicy(withPlan, 'reason here').ok).toBe(true);
    });
});

describe('no opinions, no sell prompts, no stop orders (B72)', () => {
    const OPINION = /建议|推荐|看涨|看跌|看好|看空|值得|低估|高估|抄底|止损|目标价|应该买|应该卖|recommend|advice|should (buy|sell)|undervalued|overvalued|bullish|bearish|stop[- ]loss|price target|cheap|expensive/i;
    const SELL = /卖|sell/i;
    for (const locale of ['zh', 'en']) {
        const messages = JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8'));
        it(`${locale}: stock copy carries no view on any stock`, () => {
            for (const ns of ['StockOrders', 'StockPlan', 'StockReview']) {
                expect(JSON.stringify(messages[ns]), ns).not.toMatch(OPINION);
            }
        });
        it(`${locale}: the review card never mentions selling`, () => {
            expect(JSON.stringify(messages.StockReview)).not.toMatch(SELL);
        });
    }
    it('components: no sell button, no stop order, no automatic order', () => {
        const review = readFileSync('components/StockReviewCard.tsx', 'utf8');
        expect(review).not.toMatch(SELL);
        const orders = readFileSync('components/calculator/StockOrders.tsx', 'utf8');
        expect(orders).not.toMatch(/\bstop\b/i);
        const actions = readFileSync('lib/actions/stock-plan.actions.ts', 'utf8');
        expect(actions).not.toMatch(/placeOrder|submitOrder|\/iserver\/|orders\//i);
    });
});
