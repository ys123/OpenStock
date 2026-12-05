import 'server-only';
// Daily bars, from one source: Tiingo, stored in Mongo (market_daily_bars). Every reader (the order card's reference
// close and markup, ledger valuation, dividends, moving-average alerts, base rates) reads the store; a read that finds
// the store behind the last complete session fetches only the missing days first.
//
// Request budget (Tiingo free plan: 50 an hour, 1,000 a day): a tracked symbol costs one request for its ten-year
// backfill and then one a trading day, after 16:30 New York. Tracked = held in the ledger, the ETF basket, then
// watchlists, at most 30 symbols. The basket = every ETF any user's policy versions name (R7). A symbol outside that set isn't stored; its last year is kept in memory for six
// hours (lib/market/tiingo.ts) so a stock page or a typed symbol still works.

import { connectToDatabase } from '@/database/mongoose';
import { marketDailyBarModel } from '@/database/models/market-daily-bar.model';
import { fillModel } from '@/database/models/ledger.model';
import { watchlistModel } from '@/database/models/watchlist.model';
import { readPolicySymbols } from '@/lib/policy-store';
import { addDays } from '@/lib/nyse-calendar';
import { assessFreshness, lastCompleteSession, type Freshness } from '@/lib/market/freshness';
import { fetchTiingoHistory, getUnstoredDailyBars } from '@/lib/market/tiingo';
import { tiingoTicker } from '@/lib/tiingo';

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

export const MAX_TRACKED = 30;
export const BACKFILL_YEARS = 10;
// After a failed or empty fetch, a symbol is not asked about again for this long
const RETRY_AFTER_MS = 60 * 60_000; // 30 tracked symbols x 1 an hour stays under the 40-an-hour cap
const TRACKED_TTL_MS = 10 * 60_000;

const normalize = (symbol: string) => (symbol || '').trim().toUpperCase();

// ---- tracked symbols -------------------------------------------------------------------------------------------

let trackedCache: { symbols: string[]; until: number } | null = null;

// Held (any user's ledger), then the basket, then watchlists, deduplicated, capped at MAX_TRACKED. Only symbols
// Tiingo's US feed can have.
export function pickTracked(held: readonly string[], basket: readonly string[], watched: readonly string[]): string[] {
    const out: string[] = [];
    for (const s of [...held, ...basket, ...watched].map(normalize)) {
        if (out.length >= MAX_TRACKED) break;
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
    const symbols = pickTracked(held.sort(), basket, watched.sort());
    trackedCache = { symbols, until: Date.now() + TRACKED_TTL_MS };
    return symbols;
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
const syncing = new Map<string, Promise<void>>();

// Brings a tracked symbol's bars up to the last complete session. Ten years on first sight; afterwards from the day
// after the newest stored bar. A split in the new rows changes every older adjClose, so the whole history is
// fetched again and replaced. Failures are logged and leave the store as it was.
async function syncSymbol(symbol: string, now = new Date()): Promise<void> {
    const latest = await latestStoredDate(symbol);
    const expected = lastCompleteSession(now);
    if (latest && latest >= expected) return;
    const tried = lastAttempt.get(symbol);
    if (tried && now.getTime() - tried < RETRY_AFTER_MS) return;
    lastAttempt.set(symbol, now.getTime());

    const today = now.toISOString().slice(0, 10);
    const backfillFrom = `${Number(today.slice(0, 4)) - BACKFILL_YEARS}${today.slice(4)}`;
    // Only finished sessions are stored: a row for a session still trading (or not yet final) would otherwise stay
    // in the store for good, since the next sync starts after the newest stored date.
    const complete = (bars: DailyBar[]) => bars.filter((b) => b.date <= expected);
    const history = await fetchTiingoHistory(symbol, latest ? addDays(latest, 1) : backfillFrom);
    if (!history.ok) return;
    const fresh = complete(history.bars);
    if (latest && fresh.some((b) => b.splitFactor !== 1)) {
        const full = await fetchTiingoHistory(symbol, backfillFrom);
        const bars = full.ok ? complete(full.bars) : [];
        if (bars.length) await storeBars(symbol, bars, true);
        return;
    }
    await storeBars(symbol, fresh, false);
    if (fresh.some((b) => b.date >= expected)) lastAttempt.delete(symbol);
}

export async function ensureBars(symbol: string): Promise<void> {
    const pending = syncing.get(symbol);
    if (pending) return pending;
    const run = syncSymbol(symbol)
        .catch((e) => console.warn('[daily-bars] sync failed', symbol, e instanceof Error ? e.message : e))
        .finally(() => syncing.delete(symbol));
    syncing.set(symbol, run);
    return run;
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
}
