// R57, B205: saving a basket with a new ETF keeps the pre-add check as a snapshot on that policy version; the
// cooling-off period is unchanged, and a check that fails never stops the save.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: async () => 'user-a', requireUserIdForRead: async () => 'user-a' }));
vi.mock('@/lib/actions/finnhub.actions', () => ({ isUsEtp: async () => true }));
vi.mock('@/lib/rate-limit', () => ({ isRateLimited: async () => false }));
vi.mock('@/lib/market/daily-bars', () => ({ daysAgo: () => '2026-01-01', getDailyBars: async () => [{ date: '2026-12-10' }] }));
vi.mock('@/lib/secrets/api-keys', () => ({ tiingoCredentialsFor: async () => ({ key: 'k', plan: 'starter' }) }));
const run = vi.hoisted(() => vi.fn());
vi.mock('@/lib/etf-check-store', () => ({ runEtfPreCheck: run }));

import mongoose from 'mongoose';
import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memory-db';
import { proposePolicy } from '@/lib/actions/policy.actions';
import { DEFAULT_POLICY, FULL_WEIGHT } from '@/lib/policy';
import { readPolicyVersions } from '@/lib/policy-store';

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => { await clearMemoryDb(); run.mockReset(); });

const fakeCheck = { symbol: 'JEPQ', asOf: '2026-12-10', withholding: 0.3, reference: 'QQQI', overlap: [{ symbol: 'QQQI', overlapPct: 41.5 }], common: [], drawdown: null, referenceDrawdown: null, distributions: null, expenseRatio: 0.35, netAssets: 2e10 };
const doc = async (version: number) => mongoose.connection.db!.collection('policy_versions').findOne({ userId: 'user-a', version });

describe('pre-add snapshot (B205)', () => {
    it('a new ETF: the version carries its check; the cooling-off period is the one in force', async () => {
        run.mockResolvedValue(fakeCheck);
        const v1 = await proposePolicy(DEFAULT_POLICY, 'first');
        expect(v1.ok).toBe(true);
        expect((await doc(1))!.preAddCheck).toBeUndefined(); // QQQI only: nothing new

        const withJepq = { ...DEFAULT_POLICY, etfTargets: [{ symbol: 'QQQI', weight: 7000 }, { symbol: 'JEPQ', weight: FULL_WEIGHT - 7000 }] };
        const v2 = await proposePolicy(withJepq, 'add JEPQ');
        if (!v2.ok) throw new Error('not saved');
        expect(run).toHaveBeenCalledTimes(1);
        expect(run.mock.calls[0][1]).toBe('JEPQ');
        const saved = await doc(2);
        expect(saved!.preAddCheck).toEqual({ JEPQ: fakeCheck });
        // cooling-off unchanged: 7 days after saving
        const days = (Date.parse(v2.version.effectiveAt) - Date.parse(v2.version.createdAt)) / 86_400_000;
        expect(days).toBeCloseTo(DEFAULT_POLICY.coolingDays, 5);
        expect((await readPolicyVersions('user-a')).map((v) => v.version)).toEqual([1, 2]);
    });

    it('a check that fails is stored as null and the save goes through', async () => {
        await proposePolicy(DEFAULT_POLICY, 'first');
        run.mockRejectedValue(new Error('Tiingo down'));
        const v2 = await proposePolicy({ ...DEFAULT_POLICY, etfTargets: [{ symbol: 'QQQI', weight: 5000 }, { symbol: 'SCHD', weight: 5000 }] }, 'add SCHD');
        expect(v2.ok).toBe(true);
        expect((await doc(2))!.preAddCheck).toEqual({ SCHD: null });
    });
});
