import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
const verifyPassword = vi.fn();
vi.mock('@/lib/better-auth/auth', () => ({
    auth: { api: { verifyPassword: (...a: unknown[]) => verifyPassword(...a), listUserAccounts: async () => [{ providerId: 'credential' }] } },
    requireUserId: async () => 'user-a',
    requireUserIdForRead: async () => 'user-a',
}));

import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memory-db';
import { deleteIbkrConnection, getSecretAudit, saveIbkrConnection } from '@/lib/actions/ibkr.actions';

const TOKEN = '123456789012345678901234';

beforeAll(async () => {
    process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    await startMemoryDb();
}, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
    await clearMemoryDb();
    verifyPassword.mockReset().mockResolvedValue({ status: true });
});

const rawAudit = () => mongoose.connection.db!.collection('audit_events').find({}).toArray();

describe('secret operation records (R35, B110)', () => {
    it('saving and removing the IBKR token each write one record, and no record holds the token', async () => {
        expect(await saveIbkrConnection({ token: TOKEN, queryId: '123456', expiresOn: '2027-06-01', currentPassword: 'pw' })).toEqual({ ok: true });
        expect(await saveIbkrConnection({ token: TOKEN.replace('1', '9'), queryId: '123456', expiresOn: '2027-06-01', currentPassword: 'pw' })).toEqual({ ok: true });
        expect(await deleteIbkrConnection({ currentPassword: 'pw' })).toEqual({ ok: true });

        const rows = await rawAudit();
        expect(rows.map((r) => [r.target, r.op, r.result, r.last4])).toEqual([
            ['ibkr', 'save', 'ok', '1234'],
            ['ibkr', 'replace', 'ok', '1234'],
            ['ibkr', 'delete', 'ok', '1234'],
        ]);
        const dump = JSON.stringify(rows);
        expect(dump).not.toContain(TOKEN);
        expect(dump).not.toContain(TOKEN.replace('1', '9'));
        expect(rows.every((r) => r.userId === 'user-a' && r.at instanceof Date)).toBe(true);
    });

    it('a wrong password is recorded as a refusal', async () => {
        verifyPassword.mockRejectedValue(new Error('bad'));
        expect(await saveIbkrConnection({ token: TOKEN, queryId: '123456', expiresOn: '2027-06-01', currentPassword: 'nope' })).toEqual({ ok: false, error: 'wrong-password' });
        expect(await deleteIbkrConnection({ currentPassword: 'nope' })).toEqual({ ok: false, error: 'wrong-password' });
        const rows = await rawAudit();
        expect(rows.map((r) => [r.op, r.result])).toEqual([['save', 'wrong-password'], ['delete', 'wrong-password']]);
        expect(rows.every((r) => r.last4 === undefined)).toBe(true);
    });

    it('Profile shows the last five, newest first', async () => {
        for (let i = 0; i < 7; i++) {
            await mongoose.connection.db!.collection('audit_events').insertOne({ userId: 'user-a', target: 'tiingo', op: 'test', result: 'ok', at: new Date(Date.UTC(2026, 11, 1 + i)) });
        }
        await mongoose.connection.db!.collection('audit_events').insertOne({ userId: 'user-b', target: 'tiingo', op: 'test', result: 'ok', at: new Date(Date.UTC(2026, 11, 30)) });
        const rows = await getSecretAudit();
        expect(rows).toHaveLength(5);
        expect(rows[0].at).toBe('2026-12-07T00:00:00.000Z');
    });
});
