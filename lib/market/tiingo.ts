import 'server-only';
// Tiingo requests, with the key from Profile -> API keys (else TIINGO_API_KEY). The key travels in the
// Authorization header and is never logged; cache entries are keyed by an 8-hex fingerprint of it.
//
// The free plan allows 50 requests an hour and 1,000 a day, so every answer is cached in memory and the server
// stops itself short of both limits: Tiingo is a fallback, and a spent allowance should cost a fallback, not an error page.

import { createHash } from 'node:crypto';
import type { DailyBar } from '@/lib/market/daily-bars';
import { getApiKey } from '@/lib/secrets/api-keys';
import {
    TIINGO_URL,
    barsFromTiingo,
    payoutsFromTiingo,
    quotesFromTiingoIex,
    tiingoError,
    tiingoTicker,
    tiingoTtmYield,
    type QuoteLike,
    type TiingoError,
    type TiingoPayout,
} from '@/lib/tiingo';

const FETCH_TIMEOUT_MS = 6000;
const HOURLY_BUDGET = 45;
const DAILY_BUDGET = 900;
const MAX_CACHE_ENTRIES = 500;

// End-of-day rows only change once a day, after the close; an hour keeps the order calculator's "last close" fresh.
const EOD_TTL_MS = 3600_000;
const IEX_TTL_MS = 10 * 60_000;
const FAILURE_TTL_MS: Record<TiingoError | 'budget', number> = {
    invalid: 3600_000,
    quota: 3600_000,
    'no-data': 24 * 3600_000,
    other: 10 * 60_000,
    budget: 5 * 60_000,
};

type Outcome = { ok: true; body: unknown } | { ok: false; error: TiingoError | 'budget' };

const cache = new Map<string, { outcome: Outcome; until: number }>();
const inFlight = new Map<string, Promise<Outcome>>();
let spent: number[] = []; // request times in ms, the last 24 hours

const fingerprint = (apiKey: string) => createHash('sha256').update(apiKey).digest('hex').slice(0, 8);

function takeBudget(now = Date.now()): boolean {
    spent = spent.filter((t) => t > now - 24 * 3600_000);
    const lastHour = spent.filter((t) => t > now - 3600_000).length;
    if (lastHour >= HOURLY_BUDGET || spent.length >= DAILY_BUDGET) return false;
    spent.push(now);
    return true;
}

function remember(key: string, outcome: Outcome, ttlMs: number) {
    cache.delete(key);
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    cache.set(key, { outcome, until: Date.now() + (outcome.ok ? ttlMs : FAILURE_TTL_MS[outcome.error]) });
}

async function request(apiKey: string, url: string): Promise<Outcome> {
    if (!takeBudget()) return { ok: false, error: 'budget' };
    try {
        const res = await fetch(url, {
            headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'application/json' },
            cache: 'no-store',
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        const body = await res.json().catch(() => null);
        const error = tiingoError(res.status, body);
        if (error) {
            console.warn(`[tiingo] ${new URL(url).pathname} failed status=${res.status} error=${error}`);
            return { ok: false, error };
        }
        return { ok: true, body };
    } catch (e) {
        console.warn(`[tiingo] ${new URL(url).pathname} unreachable: ${e instanceof Error ? e.message : e}`);
        return { ok: false, error: 'other' };
    }
}

// One cached, de-duplicated GET. Nothing without a key.
async function get(path: string, params: Record<string, string>, ttlMs: number): Promise<Outcome> {
    const apiKey = await getApiKey('tiingo');
    if (!apiKey) return { ok: false, error: 'invalid' };
    const url = new URL(`${TIINGO_URL}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const key = `${fingerprint(apiKey)}:${url.pathname}${url.search}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.outcome;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const load = request(apiKey, url.toString())
        .then((outcome) => {
            remember(key, outcome, ttlMs);
            return outcome;
        })
        .finally(() => inFlight.delete(key));
    inFlight.set(key, load);
    return load;
}

const isoDaysAgo = (days: number, now = new Date()) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);

// Thirteen months of daily rows: covers six months of bars for the order calculator, SMA 200, and a trailing
// year of dividends, so all three share one request per symbol per hour. The start date is rounded to the day,
// so the cache key holds all day.
async function getYearOfRows(symbol: string): Promise<unknown | null> {
    const ticker = tiingoTicker(symbol);
    if (!ticker) return null;
    const outcome = await get(`/tiingo/daily/${encodeURIComponent(ticker)}/prices`, { startDate: isoDaysAgo(400) }, EOD_TTL_MS);
    return outcome.ok ? outcome.body : null;
}

// Daily bars oldest first, for when Yahoo can't be reached. null = no key, no data or Tiingo unreachable.
export async function getTiingoDailyBars(symbol: string, sinceDays = 400): Promise<DailyBar[] | null> {
    const bars = barsFromTiingo(await getYearOfRows(symbol));
    if (!bars?.length) return null;
    const since = isoDaysAgo(sinceDays);
    return bars.filter((b) => b.date >= since);
}

// Trailing twelve-month dividend yield in percent, from the same rows. null without a key or data.
export async function getTiingoDividendYield(symbol: string): Promise<number | null> {
    const rows = await getYearOfRows(symbol);
    return rows ? tiingoTtmYield(rows) : null;
}

// Five years of ex-dates and cash amounts, newest first, for a dividend history card. The daily rows carry each
// distribution on its ex-date; there are no pay dates. Cached six hours: dividends are declared weeks ahead.
export async function getTiingoDividends(symbol: string): Promise<{ price: number | null; payouts: TiingoPayout[] } | null> {
    const ticker = tiingoTicker(symbol);
    if (!ticker) return null;
    const outcome = await get(`/tiingo/daily/${encodeURIComponent(ticker)}/prices`, { startDate: isoDaysAgo(5 * 366) }, 6 * 3600_000);
    if (!outcome.ok) return null;
    const payouts = payoutsFromTiingo(outcome.body);
    const price = barsFromTiingo(outcome.body)?.at(-1)?.close ?? null;
    return payouts ? { price, payouts } : null;
}

// IEX quotes (15 minutes delayed or Tiingo's own last price), for symbols Finnhub couldn't price. One request for
// the whole list, cached ten minutes per list. Keyed by the symbols passed in; missing ones had no quote.
export async function getTiingoQuotes(symbols: string[]): Promise<Record<string, QuoteLike>> {
    const usable = [...new Set(symbols.filter((s) => tiingoTicker(s)))].sort();
    if (!usable.length) return {};
    const tickers = usable.map((s) => tiingoTicker(s)!.toLowerCase()).join(',');
    const outcome = await get('/iex/', { tickers }, IEX_TTL_MS);
    return outcome.ok ? quotesFromTiingoIex(outcome.body, usable) : {};
}

// Tests only
export async function resetTiingoState() {
    cache.clear();
    inFlight.clear();
    spent = [];
}
