import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

const PASSWORD = 'correct horse battery';
const USER_KEY = 'adanos-user-key-0123456789';

const h = vi.hoisted(() => {
    const rows = new Map<string, Record<string, unknown>>();
    const id = (q: { userId: string; provider: string }) => `${q.userId}:${q.provider}`;
    return {
        rows,
        state: { userId: 'user-a' as string | null, accounts: ['credential'], limited: false },
        model: {
            findOne: (q: { userId: string; provider: string }) => ({ lean: async () => rows.get(id(q)) ?? null }),
            updateOne: vi.fn(async (q: { userId: string; provider: string }, update: { $set?: object; $unset?: Record<string, 1> }) => {
                const next: Record<string, unknown> = { ...(rows.get(id(q)) ?? { ...q, createdAt: new Date() }), ...update.$set, updatedAt: new Date() };
                for (const field of Object.keys(update.$unset ?? {})) delete next[field];
                rows.set(id(q), next);
            }),
            deleteOne: vi.fn(async (q: { userId: string; provider: string }) => { rows.delete(id(q)); }),
        },
    };
});

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/database/mongoose', () => ({ connectToDatabase: vi.fn(async () => ({ connection: {} })), isWorkersRuntime: () => false }));
vi.mock('@/database/models/user-secret.model', () => ({ USER_SECRET_PROVIDERS: ['adanos', 'alphai'], userSecretModel: () => h.model }));
vi.mock('@/lib/rate-limit', () => ({ isRateLimited: vi.fn(async () => h.state.limited) }));
vi.mock('@/lib/better-auth/auth', () => {
    const requireUserId = async () => {
        if (!h.state.userId) throw new Error('Unauthorized');
        return h.state.userId;
    };
    return {
        requireUserId,
        requireUserIdForRead: requireUserId,
        getSession: async () => (h.state.userId ? { user: { id: h.state.userId } } : null),
        auth: {
            api: {
                verifyPassword: vi.fn(async ({ body }: { body: { password: string } }) => {
                    if (body.password !== PASSWORD) throw new Error('Invalid password');
                    return { status: true };
                }),
                listUserAccounts: vi.fn(async () => h.state.accounts.map((providerId) => ({ providerId }))),
            },
        },
    };
});

import { deleteApiKey, getApiKeyStatus, saveApiKey, testApiKey } from '@/lib/actions/api-keys.actions';

let fetchSpy: MockInstance<typeof fetch>;
const respond = (status: number) => fetchSpy.mockResolvedValue(new Response('{"stocks":[]}', { status }));

beforeEach(() => {
    process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    h.rows.clear();
    h.state.userId = 'user-a';
    h.state.accounts = ['credential'];
    h.state.limited = false;
    h.model.updateOne.mockClear();
    h.model.deleteOne.mockClear();
    fetchSpy = vi.spyOn(global, 'fetch');
    respond(200);
});

afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.SECRETS_ENCRYPTION_KEY;
    delete process.env.ADANOS_API_KEY;
    delete process.env.ALPHAI_API_KEY;
    delete process.env.FINNHUB_API_KEY;
});

describe('saveApiKey', () => {
    it('refuses a signed-out caller', async () => {
        h.state.userId = null;
        await expect(saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toEqual({ ok: false, error: 'unauthorized' });
        await expect(getApiKeyStatus()).rejects.toThrow('Unauthorized');
        expect(h.model.updateOne).not.toHaveBeenCalled();
    });

    it('writes nothing when the password is wrong', async () => {
        await expect(saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: 'nope' })).resolves.toEqual({ ok: false, error: 'wrong-password' });
        expect(h.model.updateOne).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('refuses an unknown provider', async () => {
        await expect(saveApiKey({ provider: 'finnhub' as never, apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toEqual({ ok: false, error: 'bad-provider' });
        expect(h.model.updateOne).not.toHaveBeenCalled();
    });

    it('ignores a userId sent by the browser', async () => {
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD, userId: 'victim' } as never);
        expect([...h.rows.keys()]).toEqual(['user-a:adanos']);
    });

    it('stores only ciphertext, IV, tag and the last four characters', async () => {
        await expect(saveApiKey({ provider: 'adanos', apiKey: `  ${USER_KEY} `, currentPassword: PASSWORD })).resolves.toMatchObject({ ok: true, checked: true });
        const row = h.rows.get('user-a:adanos')!;
        expect(Object.keys(row).sort()).toEqual(['authTag', 'ciphertext', 'createdAt', 'iv', 'keyVersion', 'last4', 'provider', 'updatedAt', 'userId']);
        expect(row.last4).toBe('6789');
        expect(JSON.stringify(row)).not.toContain(USER_KEY);
        const [, init] = fetchSpy.mock.calls[0];
        expect((init?.headers as Record<string, string>)['X-API-Key']).toBe(USER_KEY);
        expect(String(fetchSpy.mock.calls[0][0])).not.toContain(USER_KEY);
    });

    it('keeps no last four for a short key', async () => {
        await saveApiKey({ provider: 'alphai', apiKey: 'short-key-1', currentPassword: PASSWORD });
        expect(h.rows.get('user-a:alphai')).not.toHaveProperty('last4');
    });

    it('rejects a malformed key', async () => {
        for (const apiKey of ['short', 'has a space inside', 'x'.repeat(257), 'ключ-ключ-ключ']) {
            await expect(saveApiKey({ provider: 'adanos', apiKey, currentPassword: PASSWORD })).resolves.toEqual({ ok: false, error: 'bad-format' });
        }
        expect(h.model.updateOne).not.toHaveBeenCalled();
    });

    it('does not save a key the provider rejects', async () => {
        respond(401);
        await expect(saveApiKey({ provider: 'alphai', apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toEqual({ ok: false, error: 'rejected', status: 401 });
        expect(h.rows.size).toBe(0);
    });

    it('saves anyway, unchecked, when the provider is down or out of quota', async () => {
        for (const status of [429, 503]) {
            respond(status);
            await expect(saveApiKey({ provider: 'alphai', apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toEqual({ ok: true, checked: false, status });
        }
        fetchSpy.mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
        await expect(saveApiKey({ provider: 'alphai', apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toMatchObject({ ok: true, checked: false });
        expect(h.rows.has('user-a:alphai')).toBe(true);
    });

    it('stops at the rate limit', async () => {
        h.state.limited = true;
        await expect(saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toEqual({ ok: false, error: 'rate-limited' });
        expect(h.model.updateOne).not.toHaveBeenCalled();
    });

    it('refuses to save without a master key', async () => {
        delete process.env.SECRETS_ENCRYPTION_KEY;
        await expect(saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD })).resolves.toEqual({ ok: false, error: 'no-master-key' });
    });
});

describe('getApiKeyStatus', () => {
    it('reports sources without returning any key or ciphertext', async () => {
        process.env.ALPHAI_API_KEY = 'server-alphai-key-xyz';
        process.env.FINNHUB_API_KEY = 'finnhub-key';
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        const status = await getApiKeyStatus();
        expect(status).toMatchObject({
            providers: [
                { provider: 'adanos', source: 'user', last4: '6789' },
                { provider: 'alphai', source: 'server' },
            ],
            finnhub: 'server',
            canSave: true,
        });
        const json = JSON.stringify(status);
        const row = h.rows.get('user-a:adanos')!;
        for (const secret of [USER_KEY, 'server-alphai-key-xyz', 'finnhub-key', row.ciphertext, row.iv, row.authTag]) {
            expect(json).not.toContain(secret as string);
        }
    });

    it('says why keys cannot be saved', async () => {
        h.state.accounts = ['github'];
        await expect(getApiKeyStatus()).resolves.toMatchObject({ canSave: false, cannotSaveReason: 'no-password' });
        delete process.env.SECRETS_ENCRYPTION_KEY;
        await expect(getApiKeyStatus()).resolves.toMatchObject({ canSave: false, cannotSaveReason: 'no-master-key', providers: [{ source: 'none' }, { source: 'none' }] });
    });

    it('marks a saved key that no longer decrypts', async () => {
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(getApiKeyStatus()).resolves.toMatchObject({ providers: [{ provider: 'adanos', source: 'user-unreadable' }, { source: 'none' }] });
    });

    it("never shows one user another user's key", async () => {
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        h.state.userId = 'user-b';
        await expect(getApiKeyStatus()).resolves.toMatchObject({ providers: [{ provider: 'adanos', source: 'none' }, { source: 'none' }] });
    });
});

describe('deleteApiKey', () => {
    it('needs the password', async () => {
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        await expect(deleteApiKey({ provider: 'adanos', currentPassword: 'nope' })).resolves.toEqual({ ok: false, error: 'wrong-password' });
        expect(h.rows.has('user-a:adanos')).toBe(true);
        await expect(deleteApiKey({ provider: 'adanos', currentPassword: PASSWORD })).resolves.toEqual({ ok: true });
        expect(h.rows.has('user-a:adanos')).toBe(false);
    });

    it("only removes the caller's own key", async () => {
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        h.state.userId = 'user-b';
        await deleteApiKey({ provider: 'adanos', currentPassword: PASSWORD, userId: 'user-a' } as never);
        expect(h.model.deleteOne).toHaveBeenCalledWith({ userId: 'user-b', provider: 'adanos' });
        expect(h.rows.has('user-a:adanos')).toBe(true);
    });
});

describe('testApiKey', () => {
    it("tests the user's key, else the server key, and reports only the result", async () => {
        process.env.ADANOS_API_KEY = 'server-adanos-key-1';
        await expect(testApiKey('adanos')).resolves.toEqual({ ok: true, result: 'ok', status: 200 });
        expect((fetchSpy.mock.calls[0][1]?.headers as Record<string, string>)['X-API-Key']).toBe('server-adanos-key-1');

        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        respond(403);
        await expect(testApiKey('adanos')).resolves.toEqual({ ok: true, result: 'invalid', status: 403 });
        expect((fetchSpy.mock.lastCall?.[1]?.headers as Record<string, string>)['X-API-Key']).toBe(USER_KEY);
        respond(429);
        await expect(testApiKey('adanos')).resolves.toEqual({ ok: true, result: 'quota', status: 429 });
    });

    it('sends the AlphAI key as a bearer token to the one-item news request', async () => {
        await saveApiKey({ provider: 'alphai', apiKey: USER_KEY, currentPassword: PASSWORD });
        await testApiKey('alphai');
        const [url, init] = fetchSpy.mock.lastCall!;
        expect(String(url)).toBe('https://api.alphai.io/api/news/?symbol=AAPL&page_size=1');
        expect(init).toMatchObject({ cache: 'no-store', headers: { Authorization: `Bearer ${USER_KEY}` } });
    });

    it('has nothing to test without a key', async () => {
        await expect(testApiKey('alphai')).resolves.toEqual({ ok: false, error: 'no-key' });
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe('logging', () => {
    it('never prints the key while saving, testing or removing', async () => {
        const output: unknown[][] = [];
        for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
            vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { output.push(args); });
        }
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: 'nope' });
        respond(401);
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        respond(503);
        await saveApiKey({ provider: 'adanos', apiKey: USER_KEY, currentPassword: PASSWORD });
        await testApiKey('adanos');
        process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
        await testApiKey('adanos');
        await getApiKeyStatus();
        await deleteApiKey({ provider: 'adanos', currentPassword: PASSWORD });

        expect(output.length).toBeGreaterThan(0);
        const printed = output.map((args) => args.map(String).join(' ')).join('\n');
        expect(printed).not.toContain(USER_KEY);
        expect(printed).not.toContain(USER_KEY.slice(0, 8));
        expect(printed).not.toContain(USER_KEY.slice(-4));
        expect(printed).toContain('[api-keys] saved provider=adanos user=user-a');
    });
});
