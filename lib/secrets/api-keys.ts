import 'server-only';
// Deliberately NOT a 'use server' module: every export of one is callable from the browser, and getApiKey returns a
// decrypted key. Only server code (the card actions, api-keys.actions.ts) imports this.

import { cache } from 'react';
import { connectToDatabase } from '@/database/mongoose';
import { userSecretModel, type UserSecretProvider } from '@/database/models/user-secret.model';
import { getSession } from '@/lib/better-auth/auth';
import { decryptSecret, secretAad } from '@/lib/secrets/crypto';
import { getAdanosBaseUrl, SOURCE_CONFIG } from '@/lib/actions/adanos.helpers';
import { ALPHAI_NEWS_URL } from '@/lib/actions/alphai.helpers';

export type ApiKeyProvider = UserSecretProvider;

const ENV_NAMES: Record<ApiKeyProvider, string> = { adanos: 'ADANOS_API_KEY', alphai: 'ALPHAI_API_KEY' };

// The server-wide fallback key from .env, used when a user has saved none.
export const envApiKey = (provider: ApiKeyProvider) => process.env[ENV_NAMES[provider]]?.trim() ?? '';

export type StoredKey =
    | { state: 'none' }
    | { state: 'ok'; key: string; last4?: string; updatedAt?: Date }
    | { state: 'unreadable'; last4?: string; updatedAt?: Date };

// The user's saved key for a provider, decrypted. A row that no longer decrypts (the master key changed or is
// missing) counts as unreadable, never as an error the page has to handle.
export async function readStoredKey(userId: string, provider: ApiKeyProvider): Promise<StoredKey> {
    const db = await connectToDatabase();
    const row = await userSecretModel(db).findOne({ userId, provider }).lean();
    if (!row) return { state: 'none' };
    try {
        const key = decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.authTag }, secretAad(userId, provider));
        return { state: 'ok', key, last4: row.last4, updatedAt: row.updatedAt };
    } catch {
        console.warn(`[api-keys] stored key unreadable provider=${provider} user=${userId}; using the server key`);
        return { state: 'unreadable', last4: row.last4, updatedAt: row.updatedAt };
    }
}

async function currentUserId(): Promise<string | null> {
    try {
        return (await getSession())?.user?.id ?? null;
    } catch {
        return null; // no request scope (build, scripts) or no database: no user key
    }
}

// The key a card should use for the signed-in user: their own saved key, else the .env key, else ''.
// cache(): one database read and one decryption per request, however many calls.
export const getApiKey = cache(async (provider: ApiKeyProvider): Promise<string> => {
    const userId = await currentUserId();
    if (userId) {
        try {
            const stored = await readStoredKey(userId, provider);
            if (stored.state === 'ok') return stored.key;
        } catch {
            console.warn(`[api-keys] could not read the saved key provider=${provider}; using the server key`);
        }
    }
    return envApiKey(provider);
});

export type ProbeResult =
    | { result: 'ok'; status: number }
    | { result: 'invalid'; status: number }
    | { result: 'quota'; status: number }
    | { result: 'unreachable'; status?: number };

const PROBE_TIMEOUT_MS = 5000;

// One cheap request with the given key. The key goes in a header only, never in the URL.
export async function probeApiKey(provider: ApiKeyProvider, apiKey: string): Promise<ProbeResult> {
    let url: URL;
    let headers: Record<string, string>;
    if (provider === 'adanos') {
        url = new URL(`${getAdanosBaseUrl()}${SOURCE_CONFIG.reddit.path}`);
        url.searchParams.set('tickers', 'AAPL');
        url.searchParams.set('days', '1');
        headers = { 'X-API-Key': apiKey };
    } else {
        url = new URL(ALPHAI_NEWS_URL);
        url.searchParams.set('symbol', 'AAPL');
        url.searchParams.set('page_size', '1');
        headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
    }
    try {
        const response = await fetch(url.toString(), {
            headers,
            cache: 'no-store',
            signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        });
        const { status } = response;
        if (status === 401 || status === 403) return { result: 'invalid', status };
        if (status === 429) return { result: 'quota', status };
        // 404 is "no data for this ticker" on Adanos: the key itself was accepted
        if (response.ok || status === 404) return { result: 'ok', status };
        return { result: 'unreachable', status };
    } catch {
        return { result: 'unreachable' };
    }
}
