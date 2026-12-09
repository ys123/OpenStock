import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_POLICY, type PolicySettings, type PolicyVersion } from '@/lib/policy';
import type { StockPlan } from '@/lib/stock-plan';

// Review of R25-R26: stock-side server actions take untrusted input; a pending policy version only shows on a stock's
// card when it changes that stock's plan; a basket ETF never lands on the stock side.

const h = vi.hoisted(() => ({
    userId: 'user-1',
    limited: false,
    isEtp: false,
    versions: [] as PolicyVersion[],
    decisions: [] as { userId: string; symbol: string; version: number }[],
    created: [] as Record<string, unknown>[],
    dupOnce: false,
}));

vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: async () => h.userId, requireUserIdForRead: async () => h.userId }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/database/mongoose', () => ({ connectToDatabase: vi.fn().mockResolvedValue({}) }));
vi.mock('@/lib/rate-limit', () => ({ isRateLimited: async () => h.limited }));
vi.mock('@/lib/actions/finnhub.actions', () => ({ isUsEtp: async () => h.isEtp }));
vi.mock('@/lib/policy-store', () => ({ readPolicyVersions: async () => h.versions }));
vi.mock('@/lib/actions/policy.actions', () => ({ proposePolicy: vi.fn() }));
vi.mock('@/lib/market/base-rates', () => ({ getBaseRates: vi.fn() }));
vi.mock('@/database/models/decision.model', () => ({
    decisionModel: () => ({
        findOne: (q: { userId: string; symbol: string }) => ({
            sort: () => ({
                lean: async () => h.decisions.filter((d) => d.userId === q.userId && d.symbol === q.symbol).sort((a, b) => b.version - a.version)[0] ?? null,
            }),
        }),
        distinct: async (_f: string, q: { userId: string }) => [...new Set(h.decisions.filter((d) => d.userId === q.userId).map((d) => d.symbol))],
        create: async (doc: { userId: string; symbol: string; version: number }) => {
            if (h.dupOnce) {
                h.dupOnce = false;
                h.decisions.push({ ...doc }); // another save took this number first
                throw Object.assign(new Error('dup'), { code: 11000 });
            }
            h.decisions.push({ ...doc });
            h.created.push(doc);
        },
    }),
}));
vi.mock('@/database/models/behavior-event.model', () => ({
    behaviorEventModel: () => ({ create: async (doc: Record<string, unknown>) => { h.created.push(doc); } }),
}));

import { answerStockReview, saveReasonCard } from '@/lib/actions/stock-plan.actions';
import { pendingPlanChanges, readStockSymbols } from '@/lib/stock-store';

const plan = (symbol: string, budget = 1000_00): StockPlan => ({ symbol, lossBudgetCents: budget, totalBuys: 8, startWeek: '2026-12-07' });
const version = (n: number, effectiveAt: string, s: Partial<PolicySettings>): PolicyVersion => ({
    version: n, settings: { ...DEFAULT_POLICY, ...s }, reason: 'r', createdAt: effectiveAt, effectiveAt,
});
const card = { why: 'Long-term reason', invalidators: ['a', 'b', 'c'], checklist: ['x'] };

beforeEach(() => {
    h.userId = 'user-1';
    h.limited = false;
    h.isEtp = false;
    h.versions = [];
    h.decisions = [];
    h.created = [];
    h.dupOnce = false;
});

describe('pending plan changes on a stock card', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    it('lists only pending versions that change this stock\'s plan', () => {
        const versions = [
            version(1, '2026-12-01T00:00:00Z', { stockPlans: [plan('NVDA')] }),
            // a basket change cooling off: NVDA's plan is the same
            version(2, '2026-12-12T00:00:00Z', { stockPlans: [plan('NVDA')], etfTargets: [{ symbol: 'QQQI', weight: 5000 }, { symbol: 'SCHD', weight: 5000 }] }),
            version(3, '2026-12-14T00:00:00Z', { stockPlans: [plan('NVDA', 2000_00)] }),
            version(4, '2026-12-15T00:00:00Z', { stockPlans: [] }),
        ];
        expect(pendingPlanChanges(versions, now, 'NVDA')).toEqual([
            { version: 3, effectiveAt: '2026-12-14T00:00:00Z', plan: plan('NVDA', 2000_00) },
            { version: 4, effectiveAt: '2026-12-15T00:00:00Z', plan: null },
        ]);
        expect(pendingPlanChanges(versions, now, 'MSFT')).toEqual([]);
    });
});

describe('reason cards', () => {
    it('refuses a fund: an ETF never joins the stock side', async () => {
        h.isEtp = true;
        await expect(saveReasonCard('QQQI', card)).resolves.toEqual({ ok: false, error: 'notStock' });
        expect(h.created).toEqual([]);
    });

    it('a save that loses the version race takes the next number instead of failing', async () => {
        h.dupOnce = true;
        await expect(saveReasonCard('NVDA', card)).resolves.toEqual({ ok: true, version: 2 });
    });

    it('an older reason card for a basket ETF does not put it on the stock side', async () => {
        h.versions = [version(1, '2026-12-01T00:00:00Z', { stockPlans: [plan('NVDA')] })];
        h.decisions = [{ userId: 'user-1', symbol: 'QQQI', version: 1 }, { userId: 'user-1', symbol: 'MSFT', version: 1 }];
        await expect(readStockSymbols('user-1')).resolves.toEqual(['MSFT', 'NVDA']);
    });
});

describe('review answers', () => {
    beforeEach(() => {
        h.versions = [version(1, '2026-12-01T00:00:00Z', { stockPlans: [plan('NVDA')] })];
    });

    it('keeps the page-sent drawdown between -100% and 0', async () => {
        await expect(answerStockReview('NVDA', 'holds', -42)).resolves.toEqual({ ok: true });
        await expect(answerStockReview('NVDA', 'broken', 5)).resolves.toEqual({ ok: true });
        await expect(answerStockReview('NVDA', 'holds', Number.NaN)).resolves.toEqual({ ok: true });
        expect(h.created.map((d) => (d.data as { drawdown: number | null }).drawdown)).toEqual([-1, 0, null]);
    });

    it('refuses a stock that is not on the user\'s stock side', async () => {
        await expect(answerStockReview('AAPL', 'holds', -0.4)).resolves.toEqual({ ok: false });
        expect(h.created).toEqual([]);
    });

    it('is rate limited', async () => {
        h.limited = true;
        await expect(answerStockReview('NVDA', 'holds', -0.4)).resolves.toEqual({ ok: false });
        expect(h.created).toEqual([]);
    });
});
