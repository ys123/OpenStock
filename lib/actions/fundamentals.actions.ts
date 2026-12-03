import 'server-only';
// Deliberately NOT a 'use server' module: these spend the user's Twelve Data and Alpha Vantage quota, so the
// browser can't call them directly. Only server components import this.

import { createHash } from 'node:crypto';
import { getApiKey } from '@/lib/secrets/api-keys';
import { getQuote, getStockMetrics } from '@/lib/actions/finnhub.actions';
import { hasFinnhubCompanyData } from '@/lib/markets';
import {
    ALPHA_VANTAGE_URL,
    TWELVE_DATA_URL,
    alphaVantageError,
    alphaVantageFinancials,
    alphaVantageTtmYield,
    twelveDataDividendYield,
    twelveDataError,
    twelveDataFinancials,
    type Financials,
    type FundamentalsSource,
    type ProviderError,
} from './fundamentals.helpers';

const FETCH_TIMEOUT_MS = 8000;
// Fundamentals change once a quarter and dividends a few times a year; the free Alpha Vantage key has 25 requests
// a day, so a symbol is asked about at most once a day per key.
const SUCCESS_TTL_MS = 24 * 3600_000;
// How long a failure is remembered before the next try, by kind
const FAILURE_TTL_MS: Record<ProviderError, number> = {
    plan: 24 * 3600_000, // the plan won't change by itself; replacing the key starts over (the cache is per key)
    invalid: 3600_000,
    quota: 3600_000,
    burst: 60_000,
    'no-data': 24 * 3600_000,
    other: 10 * 60_000,
};
const MAX_CACHE_ENTRIES = 1000;
// Alpha Vantage's free key also allows only one request a second
const ALPHA_VANTAGE_SPACING_MS = 1100;

type Provider = 'twelvedata' | 'alphavantage';
type Outcome = { ok: true; body: unknown } | { ok: false; error: ProviderError };

// Not the Next data cache: both providers answer errors (quota, plan) with HTTP 200, which it would keep for a day.
// Keyed by provider, key fingerprint (8 hex of its SHA-256, never the key) and request, so users don't share failures.
const cache = new Map<string, { outcome: Outcome; until: number }>();
const inFlight = new Map<string, Promise<Outcome>>();

const fingerprint = (apiKey: string) => createHash('sha256').update(apiKey).digest('hex').slice(0, 8);

function remember(key: string, outcome: Outcome) {
    cache.delete(key);
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(key, { outcome, until: Date.now() + (outcome.ok ? SUCCESS_TTL_MS : FAILURE_TTL_MS[outcome.error]) });
}

let alphaVantageQueue: Promise<unknown> = Promise.resolve();
// Runs Alpha Vantage requests one after another, a little over a second apart
function spaced<T>(task: () => Promise<T>): Promise<T> {
    const run = alphaVantageQueue.then(task, task);
    alphaVantageQueue = run.catch(() => undefined).then(() => new Promise((resolve) => setTimeout(resolve, ALPHA_VANTAGE_SPACING_MS)));
    return run;
}

async function request(provider: Provider, apiKey: string, path: string, params: Record<string, string>): Promise<Outcome> {
    // Twelve Data takes the key in a header. Alpha Vantage only takes it in the query string, so its URL is never logged.
    const url = new URL(provider === 'twelvedata' ? `${TWELVE_DATA_URL}/${path}` : ALPHA_VANTAGE_URL);
    if (provider === 'alphavantage') url.searchParams.set('function', path);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    if (provider === 'alphavantage') url.searchParams.set('apikey', apiKey);
    const what = `${provider} ${path} ${params.symbol ?? ''}`;
    try {
        const response = await fetch(url.toString(), {
            headers: provider === 'twelvedata' ? { Authorization: `apikey ${apiKey}` } : {},
            cache: 'no-store',
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (response.status === 401 || response.status === 403) return { ok: false, error: provider === 'twelvedata' && response.status === 403 ? 'plan' : 'invalid' };
        if (response.status === 429) return { ok: false, error: 'quota' };
        if (!response.ok) {
            console.error(`[fundamentals] ${what} failed: HTTP ${response.status}`);
            return { ok: false, error: 'other' };
        }
        const body = await response.json();
        const error = provider === 'twelvedata' ? twelveDataError(body) : alphaVantageError(body);
        if (error) {
            if (error !== 'no-data') console.warn(`[fundamentals] ${what}: ${error}`);
            return { ok: false, error };
        }
        return { ok: true, body };
    } catch {
        console.error(`[fundamentals] ${what} failed: no answer`);
        return { ok: false, error: 'other' };
    }
}

// One cached, de-duplicated request
async function fetchCached(provider: Provider, apiKey: string, path: string, params: Record<string, string>): Promise<Outcome> {
    const key = `${provider}:${fingerprint(apiKey)}:${path}:${new URLSearchParams(params).toString()}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.outcome;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const load = (provider === 'alphavantage'
        ? spaced(() => request(provider, apiKey, path, params))
        : request(provider, apiKey, path, params)
    ).then((outcome) => {
        remember(key, outcome);
        return outcome;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, load);
    return load;
}

export type DividendYield = { value: number; source: FundamentalsSource };

// Finnhub first (no extra quota), then Twelve Data (needs a Pro plan for /statistics), then Alpha Vantage
// (dividends paid in the last year over today's price). Covers ETFs, which Finnhub's metrics leave out.
export async function getDividendYield(symbol: string): Promise<DividendYield | null> {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const upper = symbol.toUpperCase();

    const finnhub = await getStockMetrics(upper);
    if (finnhub !== null) return { value: finnhub, source: 'finnhub' };

    const twelveDataKey = await getApiKey('twelvedata');
    if (twelveDataKey) {
        const outcome = await fetchCached('twelvedata', twelveDataKey, 'statistics', { symbol: upper });
        const value = outcome.ok ? twelveDataDividendYield(outcome.body) : null;
        if (value !== null) return { value, source: 'twelvedata' };
    }

    const alphaVantageKey = await getApiKey('alphavantage');
    if (alphaVantageKey) {
        const [outcome, quote] = await Promise.all([
            fetchCached('alphavantage', alphaVantageKey, 'DIVIDENDS', { symbol: upper }),
            getQuote(upper, 3600),
        ]);
        const value = outcome.ok ? alphaVantageTtmYield(outcome.body, quote?.c) : null;
        if (value !== null) return { value, source: 'alphavantage' };
    }
    return null;
}

// Whether a Financials table could come from a key at all; without one the page keeps TradingView's widget
export async function hasFinancialsSource(): Promise<boolean> {
    const [twelveData, alphaVantage] = await Promise.all([getApiKey('twelvedata'), getApiKey('alphavantage')]);
    return Boolean(twelveData || alphaVantage);
}

// Annual income statement, newest year first: Twelve Data (Pro plan) first, then Alpha Vantage (free)
export async function getFinancials(symbol: string): Promise<Financials | null> {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const upper = symbol.toUpperCase();

    const twelveDataKey = await getApiKey('twelvedata');
    if (twelveDataKey) {
        const outcome = await fetchCached('twelvedata', twelveDataKey, 'income_statement', { symbol: upper, period: 'annual' });
        const financials = outcome.ok ? twelveDataFinancials(outcome.body) : null;
        if (financials) return financials;
    }

    const alphaVantageKey = await getApiKey('alphavantage');
    if (alphaVantageKey) {
        const outcome = await fetchCached('alphavantage', alphaVantageKey, 'INCOME_STATEMENT', { symbol: upper });
        const financials = outcome.ok ? alphaVantageFinancials(outcome.body) : null;
        if (financials) return financials;
    }
    return null;
}

// Tests only
export async function resetFundamentalsCache() {
    cache.clear();
    inFlight.clear();
    alphaVantageQueue = Promise.resolve();
}
