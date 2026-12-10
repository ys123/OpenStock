// R45: integration tests for lib/actions/ibkr.actions against a real MongoDB: saving and removing need the password,
// the per-user limits hold, and nothing returned to the browser carries the token.
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
const verifyPassword = vi.fn();
const listUserAccounts = vi.fn();
let signedIn = true;
vi.mock('@/lib/better-auth/auth', () => ({
    auth: { api: { verifyPassword: (...a: unknown[]) => verifyPassword(...a), listUserAccounts: (...a: unknown[]) => listUserAccounts(...a) } },
    requireUserId: async () => { if (!signedIn) throw new Error('unauthorized'); return 'user-a'; },
    requireUserIdForRead: async () => 'user-a',
}));
const sendFlexRequest = vi.fn();
vi.mock('@/lib/ibkr/flex', async (orig) => ({ ...(await orig<typeof import('@/lib/ibkr/flex')>()), sendFlexRequest: (...a: unknown[]) => sendFlexRequest(...a) }));
const runIbkrSync = vi.fn();
vi.mock('@/lib/ibkr/sync', async (orig) => ({ ...(await orig<typeof import('@/lib/ibkr/sync')>()), runIbkrSync: (...a: unknown[]) => runIbkrSync(...a) }));

import { clearMemoryDb, startMemoryDb, stopMemoryDb } from './helpers/memory-db';
import { deleteIbkrConnection, getIbkrStatus, saveIbkrConnection, syncIbkrNow, testIbkrConnection, uploadIbkrXml } from '@/lib/actions/ibkr.actions';

const TOKEN = '123456789012345678901234';
const save = (over: Partial<Parameters<typeof saveIbkrConnection>[0]> = {}) =>
    saveIbkrConnection({ token: TOKEN, queryId: '123456', expiresOn: '2027-06-01', currentPassword: 'pw', ...over });
const conn = () => mongoose.connection.db!.collection('ibkr_connections');

beforeAll(async () => {
    process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    await startMemoryDb();
}, 120_000);
afterAll(stopMemoryDb);
beforeEach(async () => {
    await clearMemoryDb();
    signedIn = true;
    verifyPassword.mockReset().mockResolvedValue({ status: true });
    listUserAccounts.mockReset().mockResolvedValue([{ providerId: 'credential' }]);
    sendFlexRequest.mockReset().mockResolvedValue({ ok: true, referenceCode: '1' });
    runIbkrSync.mockReset().mockResolvedValue({ ok: true, added: 0, skipped: 0, warnings: [] });
});

describe('save and remove need the password', () => {
    it('a wrong password saves nothing; the right one encrypts the token; status shows only its last four', async () => {
        verifyPassword.mockRejectedValueOnce(new Error('bad'));
        expect(await save()).toEqual({ ok: false, error: 'wrong-password' });
        expect(await conn().countDocuments()).toBe(0);

        expect(await save()).toEqual({ ok: true });
        const raw = await conn().findOne({});
        expect(JSON.stringify(raw)).not.toContain(TOKEN);
        const status = await getIbkrStatus();
        expect(status).toMatchObject({ connected: true, unreadable: false, last4: '1234', queryId: '123456', expiresOn: '2027-06-01', canSave: true });
        expect(JSON.stringify(status)).not.toContain(TOKEN);
        expect(JSON.stringify(status)).not.toMatch(/ciphertext|iv|tag/i);

        // a blank token keeps the saved one and changes only the ID and date
        expect(await save({ token: '', queryId: '654321', expiresOn: '2027-07-01' })).toEqual({ ok: true });
        expect(await getIbkrStatus()).toMatchObject({ last4: '1234', queryId: '654321', expiresOn: '2027-07-01' });

        verifyPassword.mockRejectedValueOnce(new Error('bad'));
        expect(await deleteIbkrConnection({ currentPassword: 'x' })).toEqual({ ok: false, error: 'wrong-password' });
        expect(await conn().countDocuments()).toBe(1);
        expect(await deleteIbkrConnection({ currentPassword: 'pw' })).toEqual({ ok: true });
        expect(await getIbkrStatus()).toMatchObject({ connected: false });
    });

    it('checks the inputs before the password', async () => {
        expect(await save({ queryId: 'abc' })).toEqual({ ok: false, error: 'bad-query' });
        expect(await save({ expiresOn: '2027-13-45' })).toEqual({ ok: false, error: 'bad-date' });
        expect(await save({ token: 'short' })).toEqual({ ok: false, error: 'bad-token' });
        expect(await save({ currentPassword: '' })).toEqual({ ok: false, error: 'wrong-password' });
        expect(verifyPassword).not.toHaveBeenCalled();
        // a blank token with nothing saved yet: past the password, there is nothing to keep
        expect(await save({ token: '' })).toEqual({ ok: false, error: 'bad-token' });
    });

    it('no master key, signed out, or no password sign-in', async () => {
        const key = process.env.SECRETS_ENCRYPTION_KEY;
        delete process.env.SECRETS_ENCRYPTION_KEY;
        expect(await save()).toEqual({ ok: false, error: 'no-master-key' });
        expect(await getIbkrStatus()).toMatchObject({ canSave: false, cannotSaveReason: 'no-master-key' });
        process.env.SECRETS_ENCRYPTION_KEY = key;
        listUserAccounts.mockResolvedValueOnce([{ providerId: 'github' }]);
        expect(await getIbkrStatus()).toMatchObject({ canSave: false, cannotSaveReason: 'no-password' });
        signedIn = false;
        expect(await save()).toEqual({ ok: false, error: 'unauthorized' });
        expect(await deleteIbkrConnection({ currentPassword: 'pw' })).toEqual({ ok: false, error: 'unauthorized' });
        expect(await testIbkrConnection()).toEqual({ ok: false, error: 'unauthorized' });
        expect(await syncIbkrNow()).toEqual({ ok: false, error: 'unauthorized' });
        expect(await uploadIbkrXml('a.xml', '<x/>')).toEqual({ ok: false, error: 'unauthorized' });
    });
});

describe('limits', () => {
    it('five token operations a minute per user, then rate-limited', async () => {
        for (let i = 0; i < 5; i++) expect((await save()).ok).toBe(true);
        expect(await save()).toEqual({ ok: false, error: 'rate-limited' });
        expect(await testIbkrConnection()).toEqual({ ok: false, error: 'rate-limited' });
        expect(await deleteIbkrConnection({ currentPassword: 'pw' })).toEqual({ ok: false, error: 'rate-limited' });
    });

    it('pull now: twice a minute; upload: six a minute and at most 8 MB', async () => {
        expect((await syncIbkrNow()).ok).toBe(true);
        expect((await syncIbkrNow()).ok).toBe(true);
        expect(await syncIbkrNow()).toEqual({ ok: false, error: 'rate-limited' });
        expect(runIbkrSync).toHaveBeenCalledTimes(2);

        expect(await uploadIbkrXml('big.xml', 'x'.repeat(8_000_001))).toEqual({ ok: false, error: 'tooLarge' });
        for (let i = 0; i < 6; i++) expect((await uploadIbkrXml('a.xml', '<FlexQueryResponse/>')).ok).toBe(true);
        expect(await uploadIbkrXml('a.xml', '<FlexQueryResponse/>')).toEqual({ ok: false, error: 'rate-limited' });
        expect(runIbkrSync).toHaveBeenLastCalledWith('user-a', { fileName: 'a.xml', xml: '<FlexQueryResponse/>' });
    });
});

describe('test connection', () => {
    it('not connected, then the stored token is sent to IBKR and never returned', async () => {
        expect(await testIbkrConnection()).toEqual({ ok: false, error: 'not-connected' });
        await save();
        expect(await testIbkrConnection()).toEqual({ ok: true });
        expect(sendFlexRequest).toHaveBeenCalledWith(TOKEN, '123456');
        sendFlexRequest.mockResolvedValueOnce({ ok: false, error: 'TOKEN_INVALID', code: '1012' });
        const bad = await testIbkrConnection();
        expect(bad).toEqual({ ok: false, error: 'TOKEN_INVALID', code: '1012' });
        expect(JSON.stringify(bad)).not.toContain(TOKEN);
    });
});
