'use server';

// Profile → API keys. Every function here is callable from the browser, so none of them returns a key or a
// ciphertext: only states, the last four characters of long keys, and probe results. The user always comes from
// the session; nothing takes a user id from the client.

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { USER_SECRET_PROVIDERS, userSecretModel } from '@/database/models/user-secret.model';
import { auth, requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { isRateLimited } from '@/lib/rate-limit';
import { encryptSecret, hasMasterKey, KEY_VERSION, secretAad } from '@/lib/secrets/crypto';
import { envApiKey, probeApiKey, readStoredKey, type ApiKeyProvider, type ProbeResult } from '@/lib/secrets/api-keys';
import { markFailure, markSuccess } from '@/lib/market/provider-health';
import { reserveTiingoRequest } from '@/lib/market/tiingo';
import { runTiingoCheck } from '@/lib/market/tiingo-check.mjs';

export type ApiKeySource = 'user' | 'user-unreadable' | 'server' | 'none';

export type ApiKeyProviderStatus = {
    provider: ApiKeyProvider;
    source: ApiKeySource;
    last4?: string;
    updatedAt?: string;
};

export type ApiKeyStatus = {
    providers: ApiKeyProviderStatus[];
    finnhub: 'server' | 'none';
    canSave: boolean;
    cannotSaveReason?: 'no-master-key' | 'no-password';
};

export type ApiKeyActionError = 'unauthorized' | 'bad-provider' | 'rate-limited' | 'wrong-password' | 'no-master-key'
    | 'bad-format' | 'rejected' | 'no-key' | 'failed';

export type SaveApiKeyResult =
    | { ok: true; checked: boolean; status?: number }
    | { ok: false; error: ApiKeyActionError; status?: number };

export type DeleteApiKeyResult = { ok: true } | { ok: false; error: ApiKeyActionError };

export type TestApiKeyResult =
    | { ok: true; result: ProbeResult['result']; status?: number }
    | { ok: false; error: ApiKeyActionError };

const MIN_KEY_LENGTH = 8;
const MAX_KEY_LENGTH = 256;
const LAST4_MIN_LENGTH = 16; // shorter keys would give away too much of themselves
const PRINTABLE_ASCII = /^[\x21-\x7E]+$/;
const FINNHUB_ENV_NAMES = ['FINNHUB_API_KEYS', 'FINNHUB_API_KEY', 'NEXT_PUBLIC_FINNHUB_API_KEY'];

const isProvider = (value: unknown): value is ApiKeyProvider =>
    typeof value === 'string' && (USER_SECRET_PROVIDERS as readonly string[]).includes(value);

// Saving, removing and testing share one budget: 5 a minute per user.
const rateLimited = (userId: string) => isRateLimited(`api-keys:${userId}`, 5, 60);

async function currentUser(): Promise<string | null> {
    try {
        return await requireUserId();
    } catch {
        return null;
    }
}

async function hasPasswordSignIn(): Promise<boolean> {
    try {
        const accounts = await auth.api.listUserAccounts({ headers: await headers() });
        return accounts.some((account: { providerId: string }) => account.providerId === 'credential');
    } catch {
        return false;
    }
}

async function passwordMatches(password: unknown): Promise<boolean> {
    if (typeof password !== 'string' || !password) return false;
    try {
        await auth.api.verifyPassword({ headers: await headers(), body: { password } });
        return true;
    } catch {
        return false;
    }
}

export async function getApiKeyStatus(): Promise<ApiKeyStatus> {
    const userId = await requireUserIdForRead();
    const providers = await Promise.all(USER_SECRET_PROVIDERS.map(async (provider): Promise<ApiKeyProviderStatus> => {
        const stored = await readStoredKey(userId, provider);
        const updatedAt = stored.state !== 'none' ? stored.updatedAt?.toISOString() : undefined;
        if (stored.state === 'ok') return { provider, source: 'user', last4: stored.last4, updatedAt };
        if (stored.state === 'unreadable') return { provider, source: 'user-unreadable', updatedAt };
        return { provider, source: envApiKey(provider) ? 'server' : 'none' };
    }));
    const finnhub = FINNHUB_ENV_NAMES.some((name) => process.env[name]?.trim()) ? 'server' : 'none';

    let cannotSaveReason: ApiKeyStatus['cannotSaveReason'];
    if (!hasMasterKey()) cannotSaveReason = 'no-master-key';
    else if (!await hasPasswordSignIn()) cannotSaveReason = 'no-password';

    return { providers, finnhub, canSave: !cannotSaveReason, cannotSaveReason };
}

export async function saveApiKey(input: { provider: ApiKeyProvider; apiKey: string; currentPassword: string }): Promise<SaveApiKeyResult> {
    const userId = await currentUser();
    if (!userId) return { ok: false, error: 'unauthorized' };
    const provider = input?.provider;
    if (!isProvider(provider)) return { ok: false, error: 'bad-provider' };
    if (await rateLimited(userId)) return { ok: false, error: 'rate-limited' };
    if (!hasMasterKey()) return { ok: false, error: 'no-master-key' };
    if (!await passwordMatches(input.currentPassword)) {
        console.log(`[api-keys] save refused provider=${provider} user=${userId} reason=wrong-password`);
        return { ok: false, error: 'wrong-password' };
    }

    const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    if (apiKey.length < MIN_KEY_LENGTH || apiKey.length > MAX_KEY_LENGTH || !PRINTABLE_ASCII.test(apiKey)) {
        return { ok: false, error: 'bad-format' };
    }

    const probe = await probeApiKey(provider, apiKey);
    if (probe.result === 'invalid') {
        console.log(`[api-keys] save refused provider=${provider} user=${userId} reason=rejected status=${probe.status}`);
        return { ok: false, error: 'rejected', status: probe.status };
    }

    try {
        const encrypted = encryptSecret(apiKey, secretAad(userId, provider));
        const db = await connectToDatabase();
        const showLast4 = apiKey.length >= LAST4_MIN_LENGTH;
        await userSecretModel(db).updateOne(
            { userId, provider },
            {
                $set: { ...encrypted, keyVersion: KEY_VERSION, ...(showLast4 ? { last4: apiKey.slice(-4) } : {}) },
                ...(showLast4 ? {} : { $unset: { last4: 1 } }),
            },
            { upsert: true, runValidators: true },
        );
    } catch {
        console.error(`[api-keys] save failed provider=${provider} user=${userId}`);
        return { ok: false, error: 'failed' };
    }

    const checked = probe.result === 'ok';
    console.log(`[api-keys] saved provider=${provider} user=${userId} checked=${checked}`);
    revalidatePath('/profile');
    return { ok: true, checked, status: probe.status };
}

export async function deleteApiKey(input: { provider: ApiKeyProvider; currentPassword: string }): Promise<DeleteApiKeyResult> {
    const userId = await currentUser();
    if (!userId) return { ok: false, error: 'unauthorized' };
    const provider = input?.provider;
    if (!isProvider(provider)) return { ok: false, error: 'bad-provider' };
    if (await rateLimited(userId)) return { ok: false, error: 'rate-limited' };
    if (!await passwordMatches(input.currentPassword)) {
        console.log(`[api-keys] remove refused provider=${provider} user=${userId} reason=wrong-password`);
        return { ok: false, error: 'wrong-password' };
    }

    const db = await connectToDatabase();
    await userSecretModel(db).deleteOne({ userId, provider });
    console.log(`[api-keys] removed provider=${provider} user=${userId}`);
    revalidatePath('/profile');
    return { ok: true };
}

export async function testApiKey(provider: ApiKeyProvider): Promise<TestApiKeyResult> {
    const userId = await currentUser();
    if (!userId) return { ok: false, error: 'unauthorized' };
    if (!isProvider(provider)) return { ok: false, error: 'bad-provider' };
    if (await rateLimited(userId)) return { ok: false, error: 'rate-limited' };

    const stored = await readStoredKey(userId, provider);
    const apiKey = stored.state === 'ok' ? stored.key : envApiKey(provider);
    if (!apiKey) return { ok: false, error: 'no-key' };

    const probe = await probeApiKey(provider, apiKey);
    console.log(`[api-keys] tested provider=${provider} user=${userId} result=${probe.result} status=${probe.status ?? '-'}`);
    return { ok: true, result: probe.result, status: probe.status };
}

export type TiingoConnectionCheck = {
    ok: boolean;
    source: 'user' | 'server';
    rest: { status: 'pass' | 'fail'; code?: string; detail: string };
    websocket: { status: 'pass' | 'fail'; code?: string; detail: string; connected: boolean; subscribed: boolean; prices: number; marketOpen: boolean };
    requests: number;
    at: string;
};
export type TiingoConnectionResult = { ok: true; check: TiingoConnectionCheck } | { ok: false; error: ApiKeyActionError };

const CONNECTION_WAIT_MS = 30_000;

// Profile → API keys → Tiingo → "Test connection" (R13): the same three checks as scripts/check-tiingo.mjs, with the
// key the app actually uses (the user's saved key, else TIINGO_API_KEY). The REST call takes from the app's Tiingo
// budget and is recorded in provider_events. Neither the key nor its tail goes back to the browser.
export async function checkTiingoConnection(): Promise<TiingoConnectionResult> {
    const userId = await currentUser();
    if (!userId) return { ok: false, error: 'unauthorized' };
    if (await rateLimited(userId)) return { ok: false, error: 'rate-limited' };
    const stored = await readStoredKey(userId, 'tiingo').catch(() => ({ state: 'none' as const }));
    const source = stored.state === 'ok' ? 'user' : 'server';
    const apiKey = stored.state === 'ok' ? stored.key : envApiKey('tiingo');
    if (!apiKey) return { ok: false, error: 'no-key' };

    let at: Date | null = null;
    const r = await runTiingoCheck(apiKey, {
        waitMs: CONNECTION_WAIT_MS,
        beforeRest: async () => (at = await reserveTiingoRequest()) !== null,
        afterRest: (passed, code) => {
            const mark = { request: true, at: at ?? new Date() };
            if (passed) markSuccess('tiingo', mark);
            else markFailure('tiingo', code === 'invalid' || code === 'quota' ? code : 'other', mark);
        },
    });
    console.log(`[api-keys] tiingo connection check user=${userId} rest=${r.rest.status} websocket=${r.websocket.status}`);
    const { keyTail: _tail, ...check } = r;
    void _tail;
    return { ok: true, check: { ...check, source } as TiingoConnectionCheck };
}
