import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: async () => 'user-a', requireUserIdForRead: async () => 'user-a' }));
vi.mock('@/lib/chart/store', () => ({ readWithholding: async () => 0.3 }));

import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memory-db';
import { getReviewProtocol, syncProtocolSnapshot } from '@/lib/review/protocol-store';
import { PROTOCOL } from '@/lib/review/protocol';

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(clearMemoryDb);

describe('protocol snapshots (B163)', () => {
    it('writes v1 once, then v2 when a constant changes; both are listed', async () => {
        const v1 = await syncProtocolSnapshot('user-a', PROTOCOL, new Date('2026-12-10T12:00:00Z'));
        expect(v1.map((v) => v.version)).toEqual([1]);
        expect(v1[0].constants.reviewDate).toBe('2027-06-07');
        // a second page load changes nothing
        expect((await syncProtocolSnapshot('user-a', PROTOCOL)).map((v) => v.version)).toEqual([1]);

        const changed = { ...PROTOCOL, idleDaysLimit: 10 };
        const both = await syncProtocolSnapshot('user-a', changed, new Date('2027-01-05T12:00:00Z'));
        expect(both.map((v) => [v.version, v.at.slice(0, 10), v.changed])).toEqual([[1, '2026-12-10', []], [2, '2027-01-05', ['idleDaysLimit']]]);
        expect(both[1].constants.idleDaysLimit).toBe(10);
        // another user starts at v1
        expect((await syncProtocolSnapshot('user-b', PROTOCOL)).map((v) => v.version)).toEqual([1]);
    });

    it('two loads at once still give one v1', async () => {
        await Promise.all([syncProtocolSnapshot('user-a'), syncProtocolSnapshot('user-a'), syncProtocolSnapshot('user-a')]);
        expect((await syncProtocolSnapshot('user-a')).map((v) => v.version)).toEqual([1]);
    });

    it('the panel view: five questions, the ledger withholding rate against the setting', async () => {
        const view = await getReviewProtocol({
            cycles: null, behavior: null,
            annual: { valuationDate: '2026-12-09', sinceOpen: { schwab: null, ibkr: null, all: null }, years: [
                { distributionsGrossCents: 10_000, withheldCents: 0 }, { distributionsGrossCents: 10_000, withheldCents: 0 },
            ] as never },
        });
        expect(view.questions.map((q) => q.id)).toEqual(['timing', 'splitVsLump', 'focus', 'withholding', 'idle']);
        const w = view.questions[3];
        expect(w.id === 'withholding' && [w.actual, w.setting, w.status]).toEqual([0, 0.3, 'met']);
        expect(view.versions).toHaveLength(1);
    });
});
