// Tiingo plans and the limits this app keeps under each. Pure: imported by the Profile card as well as the server.
//
// Tiingo's published limits (tiingo.com/about/pricing, checked 2026-12-09):
//   Starter (free): 50 requests an hour, 1,000 a day, 500 unique symbols a month, 1 GB a month.
//   Power:          10,000 requests an hour, 100,000 a day, all symbols, 40 GB a month.
// The app caps itself below them so a bug or a restart loop can't spend the plan: Starter keeps the original
// 40 an hour and 200 a day (acceptance A4); Power keeps 80% of each.
//
// R30: the plan also sets how often the watch chart's one-day view asks IEX for five-minute bars
// (/iex/{ticker}/prices, resampleFreq=5min; INTRADAY_TTL_MS in lib/market/tiingo.ts): Power every 60 seconds,
// Starter at most every 15 minutes (the user's rule, 2026-12-09: Starter may use Tiingo or Finnhub data too). The
// live price in between comes from the IEX WebSocket (lib/market/tiingo-stream.ts) either way.
//
// There is no documented Tiingo endpoint that says which plan a key is on, so the plan is chosen by hand: in Profile →
// API keys for a saved key, or with TIINGO_PLAN=power in .env for the server's TIINGO_API_KEY. Default: Starter.

export const TIINGO_PLANS = ['starter', 'power'] as const;
export type TiingoPlan = (typeof TIINGO_PLANS)[number];
export const DEFAULT_TIINGO_PLAN: TiingoPlan = 'starter';

/** R30: how long the one-day view's five-minute bars are kept (server) and how often an open one-day view asks again
 *  (browser). Here rather than in lib/market/tiingo.ts so the client can read it. */
export const INTRADAY_TTL_MS: Record<TiingoPlan, number> = { power: 60_000, starter: 15 * 60_000 };

export const isTiingoPlan = (value: unknown): value is TiingoPlan =>
    typeof value === 'string' && (TIINGO_PLANS as readonly string[]).includes(value);

/** Anything that isn't a known plan name (missing, misspelt) reads as Starter: the safe side. */
export const parseTiingoPlan = (value: unknown): TiingoPlan => {
    const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return isTiingoPlan(v) ? v : DEFAULT_TIINGO_PLAN;
};

export type TiingoLimits = {
    /** The app's own request caps, shared by every Tiingo REST call (bars, lookups, the Profile check). */
    hourly: number;
    daily: number;
    /** R54: symbols whose daily bars are stored and kept up to date. Starter: held and basket always, then watchlist
     *  symbols first come first served, 30 in all. Power: every symbol looked at, a safety cap of 2,000. */
    maxStored: number;
    /** Requests one background fill (POST /api/market/sync-bars) may make. */
    syncMaxRequests: number;
    /** ETF checks per user per ten minutes when changing the policy basket. */
    etfChecks: number;
};

/** R54 caps on stored symbols. docs/USER_GUIDE.md (#data-storage) quotes both numbers; a test keeps them equal. */
export const STARTER_MAX_STORED = 30;
export const POWER_MAX_STORED = 2_000;

export const TIINGO_LIMITS: Record<TiingoPlan, TiingoLimits> = {
    starter: { hourly: 40, daily: 200, maxStored: STARTER_MAX_STORED, syncMaxRequests: 20, etfChecks: 20 },
    // 2,000 symbols x one request a trading day = 2,000 a day, 2.5% of Power's 80,000; one run may update all of them
    power: { hourly: 8_000, daily: 80_000, maxStored: POWER_MAX_STORED, syncMaxRequests: 2_000, etfChecks: 200 },
};

export const tiingoLimits = (plan: TiingoPlan): TiingoLimits => TIINGO_LIMITS[plan] ?? TIINGO_LIMITS.starter;
