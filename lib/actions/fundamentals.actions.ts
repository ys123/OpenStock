import 'server-only';
// Deliberately NOT a 'use server' module: these spend the user's Twelve Data, Business Quant and Alpha Vantage quota, so the
// browser can't call them directly. Only server components import this.

import { createHash } from 'node:crypto';
import { getApiKey } from '@/lib/secrets/api-keys';
import { getQuote, getStockMetrics } from '@/lib/actions/finnhub.actions';
import { hasFinnhubCompanyData } from '@/lib/markets';
import { getTiingoDividendYield } from '@/lib/market/tiingo';
import {
    ALPHA_VANTAGE_URL,
    BUSINESS_QUANT_URL,
    FINANCIAL_YEARS,
    TWELVE_DATA_URL,
    alphaVantageError,
    alphaVantageEtfProfile,
    alphaVantageFinancials,
    alphaVantageTtmYield,
    businessQuantError,
    businessQuantFinancials,
    businessQuantTtmYield,
    twelveDataDividendYield,
    twelveDataError,
    twelveDataFinancials,
    type EtfProfile,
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

type Provider = 'twelvedata' | 'businessquant' | 'alphavantage';
type Outcome = { ok: true; body: unknown } | { ok: false; error: ProviderError };

// Not the Next data cache: both providers answer errors (quota, plan) with HTTP 200, which it would keep for a day.
// Keyed by provider, key fingerprint (8 hex of its SHA-256, never the key) and request, so users don't share failures.
const cache = new Map<string, { outcome: Outcome; until: number }>();
const inFlight = new Map<string, Promise<Outcome>>();

const fingerprint = (apiKey: string) => createHash('sha256').update(apiKey).digest('hex').slice(0, 8);

// longTtlMs replaces the success and no-data TTLs for answers that change slowly (an ETF's holdings: weekly)
function remember(key: string, outcome: Outcome, longTtlMs?: number) {
    cache.delete(key);
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    const long = longTtlMs !== undefined && (outcome.ok || outcome.error === 'no-data');
    const ttl = long ? longTtlMs : outcome.ok ? SUCCESS_TTL_MS : FAILURE_TTL_MS[outcome.error];
    cache.set(key, { outcome, until: Date.now() + ttl });
}

let alphaVantageQueue: Promise<unknown> = Promise.resolve();
// Runs Alpha Vantage requests one after another, a little over a second apart
function spaced<T>(task: () => Promise<T>): Promise<T> {
    const run = alphaVantageQueue.then(task, task);
    alphaVantageQueue = run.catch(() => undefined).then(() => new Promise((resolve) => setTimeout(resolve, ALPHA_VANTAGE_SPACING_MS)));
    return run;
}

const BASE_URL: Record<Provider, string> = { twelvedata: TWELVE_DATA_URL, businessquant: BUSINESS_QUANT_URL, alphavantage: ALPHA_VANTAGE_URL };

function headersFor(provider: Provider, apiKey: string): Record<string, string> {
    if (provider === 'twelvedata') return { Authorization: `apikey ${apiKey}` };
    if (provider === 'businessquant') return { 'X-API-Key': apiKey };
    return {};
}

async function request(provider: Provider, apiKey: string, path: string, params: Record<string, string>): Promise<Outcome> {
    // Twelve Data and Business Quant take the key in a header. Alpha Vantage only takes it in the query string, so
    // its URL is never logged.
    const url = new URL(provider === 'alphavantage' ? ALPHA_VANTAGE_URL : `${BASE_URL[provider]}/${path}`);
    if (provider === 'alphavantage') url.searchParams.set('function', path);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    if (provider === 'alphavantage') url.searchParams.set('apikey', apiKey);
    const what = `${provider} ${path} ${params.symbol ?? params.ticker ?? ''}`;
    try {
        const response = await fetch(url.toString(), {
            headers: headersFor(provider, apiKey),
            cache: 'no-store',
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (provider === 'businessquant') {
            // Its error bodies say more than the status (plan vs. revoked key), and a 200 can be a sample
            const body = await response.json().catch(() => null);
            const error = businessQuantError(body, response.status);
            if (error) {
                if (error !== 'no-data') console.warn(`[fundamentals] ${what}: ${error} (HTTP ${response.status})`);
                return { ok: false, error };
            }
            return { ok: true, body };
        }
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
async function fetchCached(provider: Provider, apiKey: string, path: string, params: Record<string, string>, longTtlMs?: number): Promise<Outcome> {
    const key = `${provider}:${fingerprint(apiKey)}:${path}:${new URLSearchParams(params).toString()}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.outcome;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const load = (provider === 'alphavantage'
        ? spaced(() => request(provider, apiKey, path, params))
        : request(provider, apiKey, path, params)
    ).then((outcome) => {
        remember(key, outcome, longTtlMs);
        return outcome;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, load);
    return load;
}

export type DividendYield = { value: number; source: FundamentalsSource };

// Finnhub first (no extra quota), then Twelve Data (needs a Pro plan for /statistics), then Business Quant (free
// plan: 300 calls a day, ETFs included), then Alpha Vantage (25 a day). The last two divide the dividends paid in
// the last year by today's price. Covers ETFs, which Finnhub's metrics leave out.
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

    const businessQuantKey = await getApiKey('businessquant');
    if (businessQuantKey) {
        const [outcome, quote] = await Promise.all([
            fetchCached('businessquant', businessQuantKey, 'dividends', { ticker: upper }),
            getQuote(upper, 3600),
        ]);
        const value = outcome.ok ? businessQuantTtmYield(outcome.body, quote?.c) : null;
        if (value !== null) return { value, source: 'businessquant' };
    }

    // Tiingo's daily prices carry each ex-date's cash; its own cache and hourly budget (lib/market/tiingo.ts)
    const tiingo = await getTiingoDividendYield(upper);
    if (tiingo !== null) return { value: tiingo, source: 'tiingo' };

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
    const keys = await Promise.all([getApiKey('twelvedata'), getApiKey('businessquant'), getApiKey('alphavantage')]);
    return keys.some(Boolean);
}

// Annual income statement, newest year first: Twelve Data (Pro plan), then Business Quant, then Alpha Vantage.
// Business Quant's free plan has only the latest two years, so a short answer from it gives way to Alpha Vantage's
// four, and is kept when Alpha Vantage has nothing.
export async function getFinancials(symbol: string): Promise<Financials | null> {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const upper = symbol.toUpperCase();

    const twelveDataKey = await getApiKey('twelvedata');
    if (twelveDataKey) {
        const outcome = await fetchCached('twelvedata', twelveDataKey, 'income_statement', { symbol: upper, period: 'annual' });
        const financials = outcome.ok ? twelveDataFinancials(outcome.body) : null;
        if (financials) return financials;
    }

    let short: Financials | null = null;
    const businessQuantKey = await getApiKey('businessquant');
    if (businessQuantKey) {
        const outcome = await fetchCached('businessquant', businessQuantKey, 'statements', { ticker: upper, statement: 'IS', frequency: 'Annual', period: '5y' });
        const financials = outcome.ok ? businessQuantFinancials(outcome.body) : null;
        if (financials && financials.years.length >= FINANCIAL_YEARS) return financials;
        short = financials;
    }

    const alphaVantageKey = await getApiKey('alphavantage');
    if (alphaVantageKey) {
        const outcome = await fetchCached('alphavantage', alphaVantageKey, 'INCOME_STATEMENT', { symbol: upper });
        const financials = outcome.ok ? alphaVantageFinancials(outcome.body) : null;
        if (financials) return financials;
    }
    return short;
}

// An ETF's facts, holdings and sectors move slowly; with 25 Alpha Vantage requests a day, one per fund per week
const ETF_PROFILE_TTL_MS = 7 * 24 * 3600_000;

// Alpha Vantage ETF_PROFILE (free plan): expense ratio, net assets, holdings incl. option legs, sector weights.
// Only call it for symbols known to be ETFs: it answers {} for a stock, which would still spend a request.
export async function getEtfProfile(symbol: string): Promise<EtfProfile | null> {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const alphaVantageKey = await getApiKey('alphavantage');
    if (!alphaVantageKey) return null;
    const outcome = await fetchCached('alphavantage', alphaVantageKey, 'ETF_PROFILE', { symbol: symbol.toUpperCase() }, ETF_PROFILE_TTL_MS);
    return outcome.ok ? alphaVantageEtfProfile(outcome.body) : null;
}

// Tests only
export async function resetFundamentalsCache() {
    cache.clear();
    inFlight.clear();
    alphaVantageQueue = Promise.resolve();
}

// Business Quant /dividends as it answered (pay dates and declared dividends for the last year), for the dividends
// card; shares the cache with getDividendYield's request. null without a key or on any failure.
export async function getBusinessQuantDividends(symbol: string): Promise<unknown | null> {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const apiKey = await getApiKey('businessquant');
    if (!apiKey) return null;
    const outcome = await fetchCached('businessquant', apiKey, 'dividends', { ticker: symbol.toUpperCase() });
    return outcome.ok ? outcome.body : null;
}
