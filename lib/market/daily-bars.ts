import 'server-only';
// Daily bars, from one source: Tiingo, stored in Mongo (market_daily_bars). Every reader (the order card's reference
// close and markup, ledger valuation, dividends, moving-average alerts, base rates) reads the store; a read that finds
// the store behind the last complete session fetches only the missing days first.
//
// Request budget (Tiingo Starter: 50 an hour, 1,000 a day): a tracked symbol costs one request for its ten-year
// backfill and then one a trading day, after 16:30 New York. Tracked = held in the ledger, the ETF basket, then
// watchlists, at most 30 symbols (500 when the background key is on Power, lib/tiingo-plan.ts). The basket = every ETF any user's policy versions name (R7). A symbol outside that set isn't stored; its last year is kept in memory for six
// hours (lib/market/tiingo.ts) so a stock page or a typed symbol still works.

import { connectToDatabase } from '@/database/mongoose';
import { marketDailyBarModel } from '@/database/models/market-daily-bar.model';
import { marketBarStatusModel, type BarFailureReason } from '@/database/models/market-bar-status.model';
import { providerEventModel } from '@/database/models/provider-event.model';
import { fillModel } from '@/database/models/ledger.model';
import { watchlistModel } from '@/database/models/watchlist.model';
import { readPolicySymbols } from '@/lib/policy-store';
import { addDays } from '@/lib/nyse-calendar';
import { assessFreshness, lastCompleteSession, type Freshness } from '@/lib/market/freshness';
import { fetchTiingoHistory, getUnstoredDailyBars } from '@/lib/market/tiingo';
import { tiingoTicker, type TiingoError } from '@/lib/tiingo';
import { getBackgroundTiingoCredentials } from '@/lib/secrets/api-keys';
import { DEFAULT_TIINGO_PLAN, tiingoLimits, type TiingoPlan } from '@/lib/tiingo-plan';

// date = exchange-local YYYY-MM-DD (also the ex-date of divCash). Raw prices; adjClose is split- and dividend-adjusted.
export type DailyBar = {
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    adjClose: number;
    divCash: number;
    splitFactor: number;
    source: 'tiingo';
    fetchedAt: string; // ISO time the row was fetched
};

/** Starter's cap on tracked symbols; a Power key's is in lib/tiingo-plan.ts. */
export const MAX_TRACKED = tiingoLimits('starter').maxTracked;
export const BACKFILL_YEARS = 10;
// After a failed or empty fetch, a symbol is not asked about again for this long
const RETRY_AFTER_MS = 60 * 60_000; // tracked symbols x 1 an hour stays under the hourly cap (30 of 40; Power 500 of 8,000)
const TRACKED_TTL_MS = 10 * 60_000;

const normalize = (symbol: string) => (symbol || '').trim().toUpperCase();

// ---- tracked symbols -------------------------------------------------------------------------------------------

let trackedCache: { symbols: string[]; until: number } | null = null;

// Held (any user's ledger), then the basket, then watchlists, deduplicated, capped at `max` (the background key's
// plan). Only symbols Tiingo's US feed can have.
export function pickTracked(held: readonly string[], basket: readonly string[], watched: readonly string[], max = MAX_TRACKED): string[] {
    const out: string[] = [];
    for (const s of [...held, ...basket, ...watched].map(normalize)) {
        if (out.length >= max) break;
        if (tiingoTicker(s) && !out.includes(s)) out.push(s);
    }
    return out;
}

export async function getTrackedSymbols(): Promise<string[]> {
    if (trackedCache && trackedCache.until > Date.now()) return trackedCache.symbols;
    let held: string[] = [];
    let watched: string[] = [];
    let basket: string[] = [];
    try {
        const db = await connectToDatabase();
        [held, watched, basket] = await Promise.all([
            fillModel(db).distinct('symbol') as Promise<string[]>,
            watchlistModel(db).distinct('symbol') as Promise<string[]>,
            readPolicySymbols(),
        ]);
    } catch (e) {
        console.warn('[daily-bars] tracked symbols: database unavailable', e instanceof Error ? e.message : e);
    }
    const symbols = pickTracked(held.sort(), basket, watched.sort(), tiingoLimits(await backgroundPlan()).maxTracked);
    trackedCache = { symbols, until: Date.now() + TRACKED_TTL_MS };
    return symbols;
}

// The plan of the key the background fill uses: it pays for every tracked symbol, so it sets how many there are.
async function backgroundPlan(): Promise<TiingoPlan> {
    try {
        return (await getBackgroundTiingoCredentials()).plan;
    } catch {
        return DEFAULT_TIINGO_PLAN;
    }
}

/** Forget the cached tracked set (the plan changed in Profile): the next read picks it again. */
export function forgetTrackedSymbols() {
    trackedCache = null;
}

// ---- store -----------------------------------------------------------------------------------------------------

type Row = Omit<DailyBar, 'fetchedAt'> & { fetchedAt: Date | string };
const toBar = (r: Row): DailyBar => ({
    date: r.date, open: r.open, high: r.high, low: r.low, close: r.close, adjClose: r.adjClose,
    divCash: r.divCash ?? 0, splitFactor: r.splitFactor ?? 1, source: 'tiingo',
    fetchedAt: r.fetchedAt instanceof Date ? r.fetchedAt.toISOString() : String(r.fetchedAt),
});

async function latestStoredDate(symbol: string): Promise<string | null> {
    const db = await connectToDatabase();
    const row = await marketDailyBarModel(db).findOne({ symbol }, { date: 1 }).sort({ date: -1 }).lean();
    return row?.date ?? null;
}

async function storeBars(symbol: string, bars: readonly DailyBar[], replace: boolean) {
    const db = await connectToDatabase();
    const Bars = marketDailyBarModel(db);
    if (replace) await Bars.deleteMany({ symbol });
    if (!bars.length) return;
    await Bars.bulkWrite(bars.map((b) => ({
        updateOne: {
            filter: { symbol, date: b.date },
            update: { $set: { ...b, symbol, fetchedAt: new Date(b.fetchedAt) } },
            upsert: true,
        },
    })), { ordered: false });
}

// ---- sync ------------------------------------------------------------------------------------------------------

const lastAttempt = new Map<string, number>();
const syncing = new Map<string, Promise<SyncOutcome>>();

/** What one sync of a symbol did. 'budget': Tiingo's hourly/daily cap or the caller's request limit ran out first. */
export type SyncOutcome =
    | { status: 'current' | 'throttled' | 'stored' }
    | { status: 'failed'; reason: BarFailureReason }
    | { status: 'budget' };

/** Requests a caller allows a run of syncs (POST /api/market/sync-bars passes 20, Power 500); each Tiingo fetch takes one. */
export type RequestLimit = { left: number; background?: boolean };

const reasonOf = (e: TiingoError): BarFailureReason =>
    e === 'no-data' ? 'noData' : e === 'quota' ? 'rateLimited' : e === 'invalid' ? 'invalidKey' : 'network';

// Remembers the outcome of a request for Profile (R18). Best effort: the bars matter, the note doesn't.
async function noteAttempt(symbol: string, at: Date, reason: BarFailureReason | null) {
    try {
        const db = await connectToDatabase();
        await marketBarStatusModel(db).updateOne(
            { symbol },
            { $set: reason ? { lastAttemptAt: at, lastError: reason, lastErrorAt: at } : { lastAttemptAt: at, lastSuccessAt: at, lastError: null } },
            { upsert: true },
        );
    } catch { /* status only */ }
}

// Brings a tracked symbol's bars up to the last complete session. Ten years on first sight; afterwards from the day
// after the newest stored bar. A split in the new rows changes every older adjClose, so the whole history is
// fetched again and replaced. Failures leave the store as it was and are noted with their reason.
async function syncSymbol(symbol: string, limit?: RequestLimit, now = new Date()): Promise<SyncOutcome> {
    if (!tiingoTicker(symbol)) {
        // Noted once an hour, not on every page read that tracks it
        const t = lastAttempt.get(symbol);
        if (t && now.getTime() - t < RETRY_AFTER_MS) return { status: 'throttled' };
        lastAttempt.set(symbol, now.getTime());
        await noteAttempt(symbol, now, 'notFound');
        return { status: 'failed', reason: 'notFound' };
    }
    const latest = await latestStoredDate(symbol);
    const expected = lastCompleteSession(now);
    if (latest && latest >= expected) return { status: 'current' };
    const tried = lastAttempt.get(symbol);
    if (tried && now.getTime() - tried < RETRY_AFTER_MS) return { status: 'throttled' };
    if (limit && limit.left <= 0) return { status: 'budget' };
    lastAttempt.set(symbol, now.getTime());

    const today = now.toISOString().slice(0, 10);
    const backfillFrom = `${Number(today.slice(0, 4)) - BACKFILL_YEARS}${today.slice(4)}`;
    // Only finished sessions are stored: a row for a session still trading (or not yet final) would otherwise stay
    // in the store for good, since the next sync starts after the newest stored date.
    const complete = (bars: DailyBar[]) => bars.filter((b) => b.date <= expected);
    const fetch = async (from: string) => {
        if (limit) limit.left--;
        const res = await fetchTiingoHistory(symbol, from, !!limit?.background);
        // The shared hourly/daily budget was spent before any request went out: nothing to take from the run's limit
        if (limit && !res.ok && res.error === 'budget') limit.left++;
        return res;
    };
    const failed = async (error: TiingoError | 'budget'): Promise<SyncOutcome> => {
        if (error === 'budget') {
            lastAttempt.delete(symbol); // not the symbol's fault: the next run tries again at once
            return { status: 'budget' };
        }
        const reason = reasonOf(error);
        await noteAttempt(symbol, now, reason);
        return { status: 'failed', reason };
    };
    const history = await fetch(latest ? addDays(latest, 1) : backfillFrom);
    if (!history.ok) return failed(history.error);
    const fresh = complete(history.bars);
    if (latest && fresh.some((b) => b.splitFactor !== 1)) {
        if (limit && limit.left <= 0) return failed('budget');
        const full = await fetch(backfillFrom);
        if (!full.ok) return failed(full.error);
        const bars = complete(full.bars);
        if (bars.length) await storeBars(symbol, bars, true);
        await noteAttempt(symbol, now, null);
        return { status: 'stored' };
    }
    await storeBars(symbol, fresh, false);
    await noteAttempt(symbol, now, latest || fresh.length ? null : 'noData');
    if (fresh.some((b) => b.date >= expected)) lastAttempt.delete(symbol);
    return latest || fresh.length ? { status: 'stored' } : { status: 'failed', reason: 'noData' };
}

export async function ensureBars(symbol: string, limit?: RequestLimit, now?: Date): Promise<SyncOutcome> {
    const pending = syncing.get(symbol);
    if (pending) return pending;
    const run = syncSymbol(symbol, limit, now)
        .catch((e): SyncOutcome => {
            console.warn('[daily-bars] sync failed', symbol, e instanceof Error ? e.message : e);
            return { status: 'failed', reason: 'network' };
        })
        .finally(() => syncing.delete(symbol));
    syncing.set(symbol, run);
    return run;
}

// ---- background fill (R18) -----------------------------------------------------------------------------------------

/** Starter's requests per background run; a Power key's is in lib/tiingo-plan.ts. */
export const SYNC_MAX_REQUESTS = tiingoLimits('starter').syncMaxRequests;
export type SyncBarsResult = {
    tracked: number; behind: number; added: number; updated: number; failed: number; remaining: number; requests: number;
    /** Why each failed symbol failed, so the crontab log says it without opening Profile. Market symbols only. */
    failures: Record<string, BarFailureReason>;
    /** Why the run ended before the last symbol: Tiingo's shared budget, the run's own limit, or a failure that stops it. */
    stoppedBy?: 'budget' | BarFailureReason;
};

/**
 * Brings every tracked symbol's stored bars up to date, without waiting for a page to read them (a watchlist-only symbol
 * was never read, so it was never stored). Symbols with nothing stored go first, then the most out of date. At most
 * SYNC_MAX_REQUESTS Tiingo requests per run (Power: 500), inside the shared hourly and daily budget; what is left waits
 * for the next run. Does not widen the tracked set or its cap (30 symbols; Power 500). The run is logged in provider_events.
 */
// One run at a time: a second crontab line or a retry while a run is going waits for that run (each would otherwise
// take its own requests from the shared budget).
let fillRun: Promise<SyncBarsResult> | null = null;
export function syncTrackedBars(now = new Date()): Promise<SyncBarsResult> {
    fillRun ??= syncTrackedBarsOnce(now).finally(() => { fillRun = null; });
    return fillRun;
}

// A failure that every other symbol would meet as well (Tiingo's 429, a bad or missing key): the run stops there
// instead of spending its remaining requests on the same answer.
const STOPS_RUN: ReadonlySet<BarFailureReason> = new Set(['rateLimited', 'invalidKey']);

async function syncTrackedBarsOnce(now: Date): Promise<SyncBarsResult> {
    const symbols = await getTrackedSymbols();
    const latest = await getStoredLatest(symbols);
    const expected = lastCompleteSession(now);
    const behind = symbols
        .filter((s) => !latest[s] || latest[s]!.date < expected)
        .sort((a, b) => (latest[a]?.date ?? '').localeCompare(latest[b]?.date ?? '') || a.localeCompare(b));
    const { key, plan } = await getBackgroundTiingoCredentials();
    const maxRequests = tiingoLimits(plan).syncMaxRequests;
    const limit: RequestLimit = { left: maxRequests, background: true };
    const out: SyncBarsResult = { tracked: symbols.length, behind: behind.length, added: 0, updated: 0, failed: 0, remaining: 0, requests: 0, failures: {} };
    // No key at all (none in .env, none saved in Profile): say so once instead of failing every symbol
    if (behind.length && !key) {
        out.remaining = behind.length;
        out.stoppedBy = 'invalidKey';
        console.warn('[sync-bars] no Tiingo key: set TIINGO_API_KEY in .env or save one in Profile → API keys');
        return out;
    }
    let k = 0;
    for (; k < behind.length; k++) {
        const s = behind[k];
        const r = await ensureBars(s, limit, now);
        if (r.status === 'budget') { out.stoppedBy = 'budget'; break; }
        if (r.status === 'stored') { if (latest[s]) out.updated++; else out.added++; }
        else if (r.status === 'failed') {
            out.failed++;
            out.failures[s] = r.reason;
            if (STOPS_RUN.has(r.reason)) { out.stoppedBy = r.reason; k++; break; }
        }
    }
    out.remaining = behind.length - k;
    out.requests = maxRequests - limit.left;
    const why = Object.entries(out.failures).map(([sym, r]) => `${sym}:${r}`).join(',');
    console.log(`[sync-bars] tracked=${out.tracked} behind=${out.behind} added=${out.added} updated=${out.updated} failed=${out.failed}${why ? ` (${why})` : ''} remaining=${out.remaining} requests=${out.requests}${out.stoppedBy ? ` stoppedBy=${out.stoppedBy}` : ''}`);
    try {
        const db = await connectToDatabase();
        await providerEventModel(db).create({ provider: 'tiingo', job: 'sync-bars', ok: out.failed === 0, added: out.added, failed: out.failed, request: false, at: now });
    } catch { /* log only */ }
    return out;
}

// ---- reads -----------------------------------------------------------------------------------------------------

export type BarsResult = { bars: DailyBar[]; stored: boolean; freshness: Freshness };

// Bars oldest first, from sinceDate (YYYY-MM-DD) on; all stored history when omitted. null = no data at all (no key,
// Tiingo unreachable on first sight, or an unknown symbol).
// storedOnly: never make a Tiingo request for a symbol outside the tracked set (null instead), for callers that would
// throw an unstored answer away.
export async function getDailyBarsResult(rawSymbol: string, sinceDate?: string, opts: { storedOnly?: boolean } = {}): Promise<BarsResult | null> {
    const symbol = normalize(rawSymbol);
    if (!tiingoTicker(symbol)) return null;
    const tracked = (await getTrackedSymbols()).includes(symbol);
    if (tracked) {
        try {
            await ensureBars(symbol);
            const db = await connectToDatabase();
            const rows = await marketDailyBarModel(db)
                .find({ symbol, ...(sinceDate ? { date: { $gte: sinceDate } } : {}) }, { _id: 0, symbol: 0 })
                .sort({ date: 1 })
                .lean();
            const bars = rows.map((r) => toBar(r as unknown as Row));
            const lastDate = bars.at(-1)?.date ?? (await latestStoredDate(symbol));
            if (!lastDate) return null;
            return { bars, stored: true, freshness: assessFreshness(lastDate) };
        } catch (e) {
            console.warn('[daily-bars] store unavailable', symbol, e instanceof Error ? e.message : e);
        }
    }
    if (opts.storedOnly) return null;
    const bars = await getUnstoredDailyBars(symbol);
    if (!bars) return null;
    const since = sinceDate ? bars.filter((b) => b.date >= sinceDate) : bars;
    return { bars: since, stored: false, freshness: assessFreshness(bars.at(-1)?.date ?? null) };
}

// The newest bar's date for a symbol, after bringing a tracked one up to date: one indexed read instead of the whole
// history, for caches keyed by the last close. null for an untracked symbol (its bars aren't stored).
export async function getLatestStoredDate(rawSymbol: string): Promise<string | null> {
    const symbol = normalize(rawSymbol);
    if (!tiingoTicker(symbol) || !(await getTrackedSymbols()).includes(symbol)) return null;
    try {
        await ensureBars(symbol);
        return await latestStoredDate(symbol);
    } catch {
        return null;
    }
}

export async function getDailyBars(symbol: string, sinceDate?: string): Promise<DailyBar[] | null> {
    return (await getDailyBarsResult(symbol, sinceDate))?.bars ?? null;
}

// YYYY-MM-DD `days` calendar days before today (UTC), for sinceDate.
export const daysAgo = (days: number, now = new Date()) => addDays(now.toISOString().slice(0, 10), -days);

// Newest stored bar per tracked symbol, for Profile's market-data row. No fetching.
export async function getStoredLatest(symbols: readonly string[]): Promise<Record<string, { date: string; close: number; fetchedAt: string; count: number } | null>> {
    const out: Record<string, { date: string; close: number; fetchedAt: string; count: number } | null> = {};
    try {
        const db = await connectToDatabase();
        const Bars = marketDailyBarModel(db);
        await Promise.all(symbols.map(async (s) => {
            const [row, count] = await Promise.all([
                Bars.findOne({ symbol: s }, { date: 1, close: 1, fetchedAt: 1 }).sort({ date: -1 }).lean(),
                Bars.countDocuments({ symbol: s }),
            ]);
            out[s] = row ? { date: row.date, close: row.close, fetchedAt: new Date(row.fetchedAt).toISOString(), count } : null;
        }));
    } catch {
        for (const s of symbols) out[s] ??= null;
    }
    return out;
}

// Tests only
export function resetDailyBarsState() {
    trackedCache = null;
    lastAttempt.clear();
    syncing.clear();
    fillRun = null;
}
