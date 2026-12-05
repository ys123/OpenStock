import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory user_secrets collection and a switchable session, shared by the mocks below.
const h = vi.hoisted(() => {
    const rows = new Map<string, Record<string, unknown>>();
    const id = (q: { userId: string; provider: string }) => `${q.userId}:${q.provider}`;
    return {
        rows,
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

vi.mock('@/database/mongoose', () => ({ connectToDatabase: vi.fn(async () => ({ connection: {} })), isWorkersRuntime: () => false }));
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
    it('uses the .env key first, else the saved Tiingo key; a visitor without a session still gets only .env', async () => {
        h.session.userId = null;
        await store('user-a', 'tiingo', 'user-a-tiingo-key');
        await expect(getBackgroundTiingoKey()).resolves.toBe('user-a-tiingo-key');
        await expect(getApiKey('tiingo')).resolves.toBe('');
        process.env.TIINGO_API_KEY = 'server-tiingo-key';
        await expect(getBackgroundTiingoKey()).resolves.toBe('server-tiingo-key');
    });

    it('never hands out an Alpha Vantage key, and is empty with no key anywhere', async () => {
        h.session.userId = null;
        await store('user-a', 'alphavantage', 'user-a-av-key');
        await expect(getBackgroundTiingoKey()).resolves.toBe('');
    });
});
