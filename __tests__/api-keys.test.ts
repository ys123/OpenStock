import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory user_secrets collection and a switchable session, shared by the mocks below.
const h = vi.hoisted(() => {
    const rows = new Map<string, Record<string, unknown>>();
    const id = (q: { userId: string; provider: string }) => `${q.userId}:${q.provider}`;
    // better-auth's `user` collection: signed up in this order
    const users = [
        { _id: 'user-a', email: 'a@example.com', createdAt: new Date('2026-01-01') },
        { _id: 'user-b', email: 'b@example.com', createdAt: new Date('2026-02-01') },
    ];
    const userCollection = {
        findOne: async (q: { email: string }) => users.find((u) => u.email === q.email) ?? null,
        find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [...users].sort((x, y) => +x.createdAt - +y.createdAt).slice(0, 1) }) }) }),
    };
    return {
        rows,
        users,
        userCollection,
        session: { userId: 'user-a' as string | null },
        model: {
            findOne: (q: { userId: string; provider: string }) => ({ lean: async () => rows.get(id(q)) ?? null }),
            find: (q: { provider: string }) => ({ sort: () => ({ limit: () => ({ lean: async () => [...rows.values()].filter((r) => r.provider === q.provider).reverse() }) }) }),
            updateOne: async (q: { userId: string; provider: string }, update: { $set?: object; $unset?: Record<string, 1> }) => {
                const next: Record<string, unknown> = { ...(rows.get(id(q)) ?? { ...q, createdAt: new Date() }), ...update.$set, updatedAt: new Date() };
                for (const field of Object.keys(update.$unset ?? {})) delete next[field];
                rows.set(id(q), next);
            },
            deleteOne: async (q: { userId: string; provider: string }) => { rows.delete(id(q)); },
        },
    };
});

vi.mock('@/database/mongoose', () => ({ connectToDatabase: vi.fn(async () => ({ connection: { db: { collection: () => h.userCollection } } })), isWorkersRuntime: () => false }));
vi.mock('@/database/models/user-secret.model', () => ({ USER_SECRET_PROVIDERS: ['tiingo', 'alphavantage'], userSecretModel: () => h.model }));
vi.mock('@/lib/better-auth/auth', () => ({
    getSession: vi.fn(async () => (h.session.userId ? { user: { id: h.session.userId } } : null)),
}));

import { encryptSecret, secretAad } from '@/lib/secrets/crypto';
import { getApiKey, getBackgroundTiingoKey, readStoredKey } from '@/lib/secrets/api-keys';

const store = (userId: string, provider: 'tiingo' | 'alphavantage', key: string) =>
    h.model.updateOne({ userId, provider }, { $set: { ...encryptSecret(key, secretAad(userId, provider)), keyVersion: 1 } });

beforeEach(() => {
    process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    h.rows.clear();
    h.session.userId = 'user-a';
});

afterEach(() => {
    delete process.env.TIINGO_API_KEY;
    delete process.env.ALPHA_VANTAGE_API_KEY;
    delete process.env.SECRETS_ENCRYPTION_KEY;
    delete process.env.OWNER_EMAIL;
    vi.restoreAllMocks();
});

describe('getApiKey', () => {
    it("prefers the signed-in user's saved key over .env", async () => {
        process.env.TIINGO_API_KEY = 'server-tiingo-key';
        await store('user-a', 'tiingo', 'user-tiingo-key-1');
        await expect(getApiKey('tiingo')).resolves.toBe('user-tiingo-key-1');
    });

    it('uses the .env key when the user saved none', async () => {
        process.env.ALPHA_VANTAGE_API_KEY = '  server-alphavantage-key  ';
        await expect(getApiKey('alphavantage')).resolves.toBe('server-alphavantage-key');
    });

    it('returns an empty string when there is neither', async () => {
        await expect(getApiKey('alphavantage')).resolves.toBe('');
    });

    it("never hands one user another user's key", async () => {
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        h.session.userId = 'user-b';
        await expect(getApiKey('tiingo')).resolves.toBe('');
    });

    it('signed out, only the .env key is used', async () => {
        process.env.TIINGO_API_KEY = 'server-tiingo-key';
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        h.session.userId = null;
        await expect(getApiKey('tiingo')).resolves.toBe('server-tiingo-key');
    });

    it('falls back to .env and warns without the key when the saved one no longer decrypts', async () => {
        process.env.TIINGO_API_KEY = 'server-tiingo-key';
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString('base64'); // the master key was replaced
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(getApiKey('tiingo')).resolves.toBe('server-tiingo-key');
        expect(warn).toHaveBeenCalled();
        expect(JSON.stringify(warn.mock.calls)).not.toContain('user-a-tiingo-key');
        await expect(readStoredKey('user-a', 'tiingo')).resolves.toMatchObject({ state: 'unreadable' });
    });
});

describe('getBackgroundTiingoKey (the router fill, no session)', () => {
    it("uses the .env key first, else the owner's saved Tiingo key; a visitor without a session still gets only .env", async () => {
        h.session.userId = null;
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        await expect(getBackgroundTiingoKey()).resolves.toBe('user-a-tiingo-key');
        await expect(getApiKey('tiingo')).resolves.toBe('');
        process.env.TIINGO_API_KEY = 'server-tiingo-key';
        await expect(getBackgroundTiingoKey()).resolves.toBe('server-tiingo-key');
    });

    it('two users with keys and no .env key: only the owner (first sign-up) is used, however recent the other (B55)', async () => {
        h.session.userId = null;
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        await store('user-b', 'tiingo', 'user-b-tiingo-key'); // saved later
        await expect(getBackgroundTiingoKey()).resolves.toBe('user-a-tiingo-key');
        // the signed-in session doesn't matter either
        h.session.userId = 'user-b';
        await expect(getBackgroundTiingoKey()).resolves.toBe('user-a-tiingo-key');
    });

    it('OWNER_EMAIL picks the owner; another account never stands in for a missing owner key (B55)', async () => {
        h.session.userId = null;
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        await store('user-b', 'tiingo', 'user-b-tiingo-key');
        process.env.OWNER_EMAIL = ' B@Example.com ';
        await expect(getBackgroundTiingoKey()).resolves.toBe('user-b-tiingo-key');
        h.rows.delete('user-b:tiingo');
        await expect(getBackgroundTiingoKey()).resolves.toBe('');
        process.env.OWNER_EMAIL = 'nobody@example.com';
        await expect(getBackgroundTiingoKey()).resolves.toBe('');
    });

    it('never hands out an Alpha Vantage key, and is empty with no key anywhere', async () => {
        h.session.userId = null;
        await store('user-a', 'alphavantage', 'user-a-av-key');
        await expect(getBackgroundTiingoKey()).resolves.toBe('');
    });
});
