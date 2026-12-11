// R45: integration tests, real MongoDB, for lib/ledger/prices, lib/market/allocation, lib/market/exposure,
// lib/chart/plan-status, lib/funding and lib/actions/funding.actions. Only the outside world is mocked: Tiingo's daily
// bars, Finnhub's live quote and Alpha Vantage's ETF holdings.
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: async () => 'user-a', requireUserIdForRead: async () => 'user-a' }));
const getLiveQuotes = vi.fn();
vi.mock('@/lib/actions/finnhub.actions', () => ({ getLiveQuotes: (...a: unknown[]) => getLiveQuotes(...a) }));
const getDailyBarsResult = vi.fn();
vi.mock('@/lib/market/daily-bars', async (orig) => ({ ...(await orig<typeof import('@/lib/market/daily-bars')>()), getDailyBarsResult: (...a: unknown[]) => getDailyBarsResult(...a) }));
const getEtfProfile = vi.fn();
vi.mock('@/lib/actions/fundamentals.actions', () => ({ getEtfProfile: (...a: unknown[]) => getEtfProfile(...a) }));

import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memory-db';
import { getLedgerPrices } from '@/lib/ledger/prices';
import { getAllocation } from '@/lib/market/allocation';
import { getExposure } from '@/lib/market/exposure';
import { readPlanStatus } from '@/lib/chart/plan-status';
import { readFundingSchedule } from '@/lib/funding';
import { getFundingChanges, getFundingState, setFundingDay } from '@/lib/actions/funding.actions';
import { addManualCashFlow, addManualFill } from '@/lib/actions/ledger.actions';
import { writeImport } from '@/lib/ledger/store';
import { nowInNewYork } from '@/lib/nyse-calendar';

const db = () => mongoose.connection.db!;
const bars = (closes: Record<string, number>, stale = false) => ({
    bars: Object.entries(closes).map(([date, close]) => ({ date, open: close, high: close, low: close, close })),
    stored: true,
    freshness: { lastDate: Object.keys(closes).at(-1) ?? null, expected: '2026-12-09', behind: stale ? 3 : 0, stale },
});
const CLOSES: Record<string, Record<string, number>> = {
    QQQI: { '2026-12-08': 50, '2026-12-09': 51 },
    SCHD: { '2026-12-08': 27, '2026-12-09': 28 },
    NVDA: { '2026-12-08': 180, '2026-12-09': 182 },
};

async function policy(settings: object, version = 1, effectiveAt = new Date('2026-01-01')) {
    await db().collection('policy_versions').insertOne({ userId: 'user-a', version, settings, reason: 'test', createdAt: effectiveAt, effectiveAt });
}
const BASKET = { symbol: 'QQQI', orderType: 'single', shares: 'whole', coolingDays: 7, singleStockLimit: 0.15, etfTargets: [{ symbol: 'QQQI', weight: 6000 }, { symbol: 'SCHD', weight: 4000 }], stockPlans: [] };

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
    await clearMemoryDb();
    getLiveQuotes.mockReset().mockResolvedValue({ QQQI: { c: 51.3 }, SCHD: { c: 0 } });
    getDailyBarsResult.mockReset().mockImplementation(async (s: string) => (CLOSES[s] ? bars(CLOSES[s], s === 'SCHD') : null));
    getEtfProfile.mockReset();
});

describe('lib/ledger/prices', () => {
    it('values at the last complete close; the live quote is a reference only; stale and missing symbols', async () => {
        const p = await getLedgerPrices(['QQQI', 'SCHD', 'NONE']);
        expect(p.prices).toEqual({ QQQI: 51, SCHD: 28, NONE: null });
        expect(p.asOf).toEqual({ QQQI: '2026-12-09', SCHD: '2026-12-09' });
        expect(p.intraday).toEqual({ QQQI: 51.3, SCHD: null, NONE: null });
        expect(p.stale).toEqual(['SCHD']);
        expect(await getLedgerPrices([])).toEqual({ prices: {}, asOf: {}, intraday: {}, stale: [] });
    });
    it('Finnhub down: closes still come through', async () => {
        getLiveQuotes.mockRejectedValueOnce(new Error('down'));
        const p = await getLedgerPrices(['QQQI']);
        expect(p.prices.QQQI).toBe(51);
        expect(p.intraday.QQQI).toBeNull();
    });
});

describe('lib/market/allocation', () => {
    it('the basket at the last close against the targets in force, most underweight first', async () => {
        await policy(BASKET);
        await addManualCashFlow({ date: '2026-12-01', type: 'deposit', amount: '2000' });
        await addManualFill({ date: '2026-12-02', symbol: 'QQQI', qty: 30, price: 50, fees: '' });  // 30 × 51 = 1530
        await addManualFill({ date: '2026-12-02', symbol: 'SCHD', qty: 10, price: 27, fees: '' });  // 10 × 28 = 280
        const a = await getAllocation();
        expect(a.version).toBe(1);
        expect(a.rows.map((r) => r.symbol)).toEqual(['SCHD', 'QQQI']);
        const schd = a.rows.find((r) => r.symbol === 'SCHD')!;
        expect(schd.valueCents).toBe(28_000);
        expect(schd.currentWeight).toBeCloseTo(280 / 1810, 6);
        expect(schd.gap).toBeGreaterThan(0);
    });
    it('no policy, no holdings: the default basket with nothing held', async () => {
        const a = await getAllocation();
        expect(a.version).toBeNull();
        expect(a.rows.map((r) => [r.symbol, r.valueCents])).toEqual([['QQQI', 0]]);
    });
});

describe('lib/market/exposure', () => {
    it('look-through of a stock across IBKR (direct) and Schwab (through the ETFs held)', async () => {
        await policy(BASKET);
        await addManualCashFlow({ date: '2026-12-01', type: 'deposit', amount: '2000' });
        await addManualFill({ date: '2026-12-02', symbol: 'QQQI', qty: 20, price: 50, fees: '' }); // $1,020 at the close
        await addManualFill({ date: '2026-12-02', symbol: 'SCHD', qty: 10, price: 27, fees: '' });
        await writeImport('user-a', {
            account: 'ibkr', source: 'ibkr_flex', fileName: 'Flex', text: '', warnings: [], rows: [
                { kind: 'cash_flow', account: 'ibkr', postedDate: '2026-12-01', effectiveDate: '2026-12-01', type: 'deposit', symbol: '', amountCents: 200_000, action: 'Deposit', description: '', sourceRef: 'i1', source: 'ibkr_flex' },
                { kind: 'fill', account: 'ibkr', postedDate: '2026-12-02', effectiveDate: '2026-12-02', symbol: 'NVDA', qty: 2, price: 180, feesCents: 0, amountCents: -36_000, action: 'BUY', description: '', sourceRef: 'i2', source: 'ibkr_flex' },
            ],
        });
        getEtfProfile.mockImplementation(async (etf: string) => (etf === 'QQQI' ? { holdings: [{ symbol: 'NVDA', weight: 9 }, { symbol: 'AAPL', weight: 8 }] } : null));
        const e = await getExposure('NVDA');
        expect(e).not.toBeNull();
        expect(e!.ibkrDirectCents).toBe(36_400);              // 2 × 182
        expect(e!.ibkrTotalCents).toBe(200_400);              // $364 of NVDA + $1,640 cash
        expect(e!.viaEtf).toEqual([{ etf: 'QQQI', weight: 0.09, cents: 9_180 }]); // 9% of $1,020
        expect(e!.missingWeights).toEqual(['SCHD']);
        expect(e!.ibkrConnected).toBe(true);
        expect(e!.limit).toBe(0.15);
        expect(getEtfProfile).toHaveBeenCalledTimes(2); // only the ETFs held
    });
    it('a basket ETF or anything Schwab holds is not a stock', async () => {
        await policy(BASKET);
        expect(await getExposure('SCHD')).toBeNull();
        await addManualFill({ date: '2026-12-02', symbol: 'JEPQ', qty: 1, price: 50, fees: '' });
        expect(await getExposure('JEPQ')).toBeNull();
        const none = await getExposure('MSFT');
        expect(none).toMatchObject({ ibkrConnected: false, ibkrDirectCents: 0 });
    });
});

describe('lib/chart/plan-status', () => {
    it('in the plan: a basket ETF, a planned stock or anything held; cooling days of the version in force', async () => {
        await policy({ ...BASKET, coolingDays: 10, stockPlans: [{ symbol: 'MSFT', lossBudgetCents: 50_000, totalBuys: 10, startWeek: '2026-12-07' }] });
        expect(await readPlanStatus('user-a', 'SCHD')).toEqual({ inPlan: true, coolingDays: 10 });
        expect(await readPlanStatus('user-a', 'MSFT')).toEqual({ inPlan: true, coolingDays: 10 });
        expect(await readPlanStatus('user-a', 'NVDA')).toEqual({ inPlan: false, coolingDays: 10 });
        await addManualFill({ date: '2026-12-02', symbol: 'NVDA', qty: 1, price: 180, fees: '' });
        expect((await readPlanStatus('user-a', 'NVDA')).inPlan).toBe(true);
        await addManualFill({ date: '2026-12-03', symbol: 'NVDA', qty: -1, price: 181, fees: '', note: 'test' });
        expect((await readPlanStatus('user-a', 'NVDA')).inPlan).toBe(false);
        // a version still cooling off doesn't count yet
        await policy({ ...BASKET, etfTargets: [{ symbol: 'NVDA', weight: 10_000 }] }, 2, new Date(Date.now() + 86_400_000));
        expect((await readPlanStatus('user-a', 'NVDA')).inPlan).toBe(false);
    });
    it('no policy: the default basket and cooling-off', async () => {
        expect(await readPlanStatus('user-b', 'QQQI')).toEqual({ inPlan: true, coolingDays: 7 });
    });
});

describe('lib/funding and the funding-day actions', () => {
    it('default 8th; a change applies from the next cycle and is logged once', async () => {
        expect(await readFundingSchedule('user-a')).toEqual([]);
        const before = await getFundingState();
        expect(before).toMatchObject({ schedule: [], current: 8, next: 8, nextFrom: null });

        expect(await setFundingDay(40)).toEqual({ ok: false, error: 'invalid' });
        const r = await setFundingDay(15);
        expect(r.ok).toBe(true);
        expect(r.from! > nowInNewYork().date.slice(0, 7) || r.from === nowInNewYork().date.slice(0, 7)).toBe(true);
        const after = await getFundingState();
        expect(after.schedule).toEqual([{ from: r.from, day: 15 }]);
        expect(after.next).toBe(15);
        expect(await readFundingSchedule('user-a')).toEqual([{ from: r.from, day: 15 }]);

        // the same day again changes nothing in the log
        await setFundingDay(15);
        const log = await getFundingChanges();
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({ old: 8, value: 15, from: r.from });
    });

    it('drops malformed stored entries and sorts the rest', async () => {
        await db().collection('user_prefs').insertOne({ userId: 'user-a', fundingSchedule: [
            { from: '2027-03', day: 20 }, { from: 'bad', day: 10 }, { from: '2027-01', day: 99 }, { from: '2026-11', day: 12 },
        ] });
        expect(await readFundingSchedule('user-a')).toEqual([{ from: '2026-11', day: 12 }, { from: '2027-03', day: 20 }]);
    });
});
