import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/better-auth/auth', () => ({
    requireUserId: async () => 'user-a',
    requireUserIdForRead: async () => 'user-a',
}));

import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memory-db';
import { getOrderGuide } from '@/lib/actions/order-settings.actions';

const col = (name: string) => mongoose.connection.db!.collection(name);
// Wednesday 2026-12-16, 08:00 in New York
const NOW = new Date('2026-12-16T13:00:00Z');

beforeAll(startMemoryDb, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
    await clearMemoryDb();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const fill = (date: string, extra: Record<string, unknown> = {}) => ({
    userId: 'user-a', account: 'schwab', symbol: 'QQQI', qty: 4, price: 50, feesCents: 0, amountCents: -20_000,
    postedDate: date, effectiveDate: date, action: 'Buy', description: '', sourceRef: `f-${date}`, source: 'schwab_csv', ...extra,
});

describe('the order guide carries what the card’s guards need (R39, B129, B130)', () => {
    it('last Schwab import date and ledger cash (deposits less buys)', async () => {
        await col('ledger_imports').insertOne({ userId: 'user-a', account: 'schwab', source: 'schwab_csv', fileName: 'a.csv', fileSha256: 'x', added: 1, skipped: 0, warnings: [], createdAt: new Date('2026-12-10T15:00:00Z') });
        await col('ledger_cash_flows').insertOne({ userId: 'user-a', account: 'schwab', type: 'deposit', amountCents: 100_000, postedDate: '2026-12-08', effectiveDate: '2026-12-08', action: 'MoneyLink Transfer', description: '', sourceRef: 'd1', source: 'schwab_csv' });
        await col('ledger_fills').insertOne(fill('2026-12-09'));
        // IBKR money is a separate account: never counted as Schwab cash
        await col('ledger_cash_flows').insertOne({ userId: 'user-a', account: 'ibkr', type: 'deposit', amountCents: 999_999, postedDate: '2026-12-08', effectiveDate: '2026-12-08', action: 'Deposit', description: '', sourceRef: 'i1', source: 'ibkr_flex' });
        const g = await getOrderGuide('QQQI');
        expect(g.importState).toEqual({ state: 'ok', days: 6 });
        expect(g.lastImport).toBe('2026-12-10');
        expect(g.cashCents).toBe(80_000);
    });

    it('an import 36 days old is stale; never imported is "never" with unknown cash', async () => {
        expect((await getOrderGuide('QQQI')).importState).toEqual({ state: 'never', days: null });
        expect((await getOrderGuide('QQQI')).cashCents).toBeNull();
        await col('ledger_imports').insertOne({ userId: 'user-a', account: 'schwab', source: 'schwab_csv', fileName: 'a.csv', fileSha256: 'x', added: 1, skipped: 0, warnings: [], createdAt: new Date('2026-11-10T15:00:00Z') });
        expect((await getOrderGuide('QQQI')).importState).toEqual({ state: 'stale', days: 36 });
        // an IBKR import doesn't count as a Schwab one
        await col('ledger_imports').insertOne({ userId: 'user-a', account: 'ibkr', source: 'ibkr_flex', fileName: 'f.xml', fileSha256: 'y', added: 1, skipped: 0, warnings: [], createdAt: new Date('2026-12-15T15:00:00Z') });
        expect((await getOrderGuide('QQQI')).importState.state).toBe('stale');
    });
});
