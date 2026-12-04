'use server';

import { createHash } from 'node:crypto';
import { getApiKey } from '@/lib/secrets/api-keys';
import {
    ALPHAI_MAX_ITEMS,
    ALPHAI_NEWS_URL,
    ALPHAI_MIN_RELEVANCE,
    isAlphaiSymbol,
    normalizeAlphaiNews,
    type AlphaiTickerNews,
} from './alphai.helpers';

const FETCH_TIMEOUT_MS = 5000;
// The free AlphAI key allows 100 requests a day. Successful answers go to the Next data cache, which Vercel
// shares across instances, so each symbol is asked about once an hour in total.
const NEWS_TTL_SECONDS = 3600;
// The data cache keeps only 200s, so a failed or rate-limited symbol waits ten minutes here before the next try.
const FAILURE_TTL_MS = 10 * 60_000;
const MAX_FAILURE_ENTRIES = 500;

// Keyed by key fingerprint + symbol, so one user's wrong key doesn't hold back everyone else for ten minutes.
// The fingerprint is the first 8 hex characters of the key's SHA-256: the key itself is never stored here.
const failedUntil = new Map<string, number>();

// The signed-in user's key from Profile → API keys, else ALPHAI_API_KEY. Only ever sent as a header.
function getAlphaiApiKey(): Promise<string> {
    return getApiKey('alphai');
}

const failureKey = (apiKey: string, symbol: string) =>
    `${createHash('sha256').update(apiKey).digest('hex').slice(0, 8)}:${symbol}`;

function markFailed(key: string) {
    failedUntil.delete(key);
    if (failedUntil.size >= MAX_FAILURE_ENTRIES) failedUntil.delete(failedUntil.keys().next().value!);
    failedUntil.set(key, Date.now() + FAILURE_TTL_MS);
}

// ttlSeconds: the Overview asks for several watchlist symbols at once, so it passes a longer TTL to stay inside
// the free plan's 100 requests a day. The cache entry is shared with the stock page (same URL).
export async function getAlphaiTickerNews(symbol: string, ttlSeconds = NEWS_TTL_SECONDS): Promise<AlphaiTickerNews | null> {
    const apiKey = await getAlphaiApiKey();
    const normalizedSymbol = symbol?.trim().toUpperCase() ?? '';
    if (!apiKey || !isAlphaiSymbol(normalizedSymbol)) {
        return null;
    }
    const failedKey = failureKey(apiKey, normalizedSymbol);
    if ((failedUntil.get(failedKey) ?? 0) > Date.now()) {
        return null;
    }

    const url = new URL(ALPHAI_NEWS_URL);
    url.searchParams.set('symbol', normalizedSymbol);
    url.searchParams.set('page_size', String(ALPHAI_MAX_ITEMS));
    url.searchParams.set('min_relevance', String(ALPHAI_MIN_RELEVANCE));
    // One row per story, so five reprints of the same event don't fill the card
    url.searchParams.set('collapse', 'story');

    try {
        const response = await fetch(url.toString(), {
            headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
            },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            next: { revalidate: ttlSeconds },
        });

        if (!response.ok) {
            console.error(`AlphAI news request failed for ${normalizedSymbol}: ${response.status}`);
            markFailed(failedKey);
            return null;
        }

        return normalizeAlphaiNews(normalizedSymbol, await response.json());
    } catch (error) {
        console.error(`AlphAI news request failed for ${normalizedSymbol}`, error);
        markFailed(failedKey);
        return null;
    }
}
