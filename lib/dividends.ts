// Dividend history, trailing and forward yield and the next ex-dividend date, built from Yahoo Finance's chart endpoint
// (events=div: every ex-date and cash amount, free, no key) and, when a key is set, Business Quant's /dividends
// (payment dates and declared next dividends for the last year). Pure functions; the fetching lives in
// lib/actions/dividends.actions.ts.

export type Payout = {
    exDate: string; // YYYY-MM-DD, exchange-local
    payDate: string | null;
    amount: number; // cash per share, in the listing currency
};

export type DividendFrequency = 52 | 12 | 4 | 2 | 1;

export type NextExDate = { date: string; estimated: boolean; amount: number | null };

export type DividendSummary = {
    source: 'yahoo' | 'tiingo' | 'businessquant';
    currency: string;
    price: number | null;
    payouts: Payout[]; // newest first
    frequency: DividendFrequency | null;
    ttmAmount: number; // cash with an ex-date in the last 12 months
    ttmCount: number;
    ttmYield: number | null; // percent
    forwardYield: number | null; // latest payout x payouts a year, over price, in percent
    next: NextExDate | null;
    // Business Quant's own trailing total, when it was asked: agrees = within 5% of ours
    check: { ttmAmount: number; agrees: boolean } | null;
};

// What a watchlist row needs. The yield is worked out in the browser from the live price.
export type DividendSnapshot = {
    ttmAmount: number;
    frequency: DividendFrequency | null;
    nextExDate: string | null;
    nextEstimated: boolean;
};

// "2026-12-16" -> "Dec 16" (with the year when it isn't this year's), in the reader's language
export function formatDividendDate(isoDate: string, locale = 'en', withYear?: boolean): string {
    const date = new Date(`${isoDate}T00:00:00Z`);
    const showYear = withYear ?? isoDate.slice(0, 4) !== String(new Date().getUTCFullYear());
    try {
        return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(showYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(date);
    } catch {
        return isoDate;
    }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const toNumber = (value: unknown): number | null => {
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const dayNumber = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS;
const isoFromDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const todayIso = (now = new Date()) => now.toISOString().slice(0, 10);

type YahooChart = {
    chart?: {
        result?: Array<{
            meta?: { currency?: string; regularMarketPrice?: number; gmtoffset?: number };
            events?: { dividends?: Record<string, { amount?: number; date?: number }> };
        }>;
    };
};

// Yahoo /v8/finance/chart?events=div. Each event's `date` is the ex-date's market open in UTC seconds; the
// exchange's offset turns it into the local calendar date. null = not a chart answer; payouts [] = never paid.
export function dividendsFromYahooChart(json: unknown): { currency: string; price: number | null; payouts: Payout[] } | null {
    const result = (json as YahooChart)?.chart?.result?.[0];
    if (!result || !isObject(result.meta)) return null;
    const offset = toNumber(result.meta.gmtoffset) ?? 0;
    const byDate = new Map<string, Payout>();
    for (const event of Object.values(result.events?.dividends ?? {})) {
        const amount = toNumber(event?.amount);
        const ts = toNumber(event?.date);
        if (amount === null || amount <= 0 || ts === null) continue;
        const exDate = new Date((ts + offset) * 1000).toISOString().slice(0, 10);
        byDate.set(exDate, { exDate, payDate: null, amount });
    }
    const price = toNumber(result.meta.regularMarketPrice);
    return {
        currency: typeof result.meta.currency === 'string' && result.meta.currency ? result.meta.currency : 'USD',
        price: price !== null && price > 0 ? price : null,
        payouts: [...byDate.values()].sort((a, b) => b.exDate.localeCompare(a.exDate)),
    };
}

export type BusinessQuantDividends = { payouts: Payout[]; ttmAmount: number | null; nextExDate: string | null };

// Business Quant /dividends (free plan: the last 365 days). Rows are { dividend, ex_date, payment_date }; a row
// whose ex-date is still ahead is a declared dividend. metadata.nextdividend is a date when one is announced.
export function businessQuantDividends(body: unknown): BusinessQuantDividends | null {
    if (!isObject(body) || !Array.isArray(body.data)) return null;
    const payouts: Payout[] = [];
    for (const row of body.data) {
        if (!isObject(row)) continue;
        const amount = toNumber(row.dividend);
        const exDate = typeof row.ex_date === 'string' ? row.ex_date.slice(0, 10) : '';
        if (amount === null || amount <= 0 || !ISO_DATE.test(exDate)) continue;
        const pay = typeof row.payment_date === 'string' ? row.payment_date.slice(0, 10) : '';
        payouts.push({ exDate, payDate: ISO_DATE.test(pay) ? pay : null, amount });
    }
    payouts.sort((a, b) => b.exDate.localeCompare(a.exDate));
    const metadata = isObject(body.metadata) ? body.metadata : {};
    const next = typeof metadata.nextdividend === 'string' ? metadata.nextdividend.slice(0, 10) : '';
    return { payouts, ttmAmount: toNumber(metadata.ttmdividend), nextExDate: ISO_DATE.test(next) ? next : null };
}

// Payouts a year from the typical gap between recent ex-dates. Option-income ETFs (QQQI, JEPQ, JEPI) are monthly.
export function dividendFrequency(payouts: Payout[]): DividendFrequency | null {
    const recent = payouts.slice(0, 7);
    if (recent.length < 2) return recent.length === 1 ? 1 : null;
    const gaps = recent.slice(1).map((p, i) => dayNumber(recent[i].exDate) - dayNumber(p.exDate)).sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)];
    if (median <= 10) return 52;
    if (median <= 45) return 12;
    if (median <= 130) return 4;
    if (median <= 250) return 2;
    return 1;
}

const median = (values: number[]) => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];

// The next ex-date: one already declared (Business Quant) wins; otherwise the last ex-date plus the typical gap,
// marked estimated. A payer that has skipped more than two of its usual dates is treated as having stopped.
export function nextExDate(payouts: Payout[], frequency: DividendFrequency | null, today: string, declared: string | null = null): NextExDate | null {
    const upcoming = payouts.filter((p) => p.exDate > today);
    if (upcoming.length) {
        const soonest = upcoming[upcoming.length - 1];
        return { date: soonest.exDate, estimated: false, amount: soonest.amount };
    }
    if (declared && declared > today) return { date: declared, estimated: false, amount: null };
    if (!frequency || payouts.length < 2) return null;
    const recent = payouts.slice(0, 7);
    const gap = Math.round(median(recent.slice(1).map((p, i) => dayNumber(recent[i].exDate) - dayNumber(p.exDate))));
    let next = dayNumber(payouts[0].exDate) + gap;
    const todayDay = dayNumber(today);
    for (let skipped = 0; next <= todayDay; skipped++) {
        if (skipped >= 2) return null;
        next += gap;
    }
    return { date: isoFromDay(next), estimated: true, amount: null };
}

// Pay dates from Business Quant onto Yahoo's ex-dates (same date, or within three days for a late correction),
// plus any declared payout Yahoo doesn't list yet.
export function mergePayouts(primary: Payout[], extra: Payout[]): Payout[] {
    const merged = primary.map((p) => ({ ...p }));
    for (const e of extra) {
        const match = merged.find((p) => Math.abs(dayNumber(p.exDate) - dayNumber(e.exDate)) <= 3);
        if (match) match.payDate ??= e.payDate;
        else if (!merged.length || e.exDate > merged[0].exDate) merged.push({ ...e });
    }
    return merged.sort((a, b) => b.exDate.localeCompare(a.exDate));
}

// Everything the card and the watchlist show. Trailing = ex-dates in the last 365 days that have passed, capped at
// one year's worth of payouts so a monthly payer whose dates drift isn't counted thirteen times.
export function summarizeDividends(input: {
    source: DividendSummary['source'];
    currency: string;
    price: number | null;
    payouts: Payout[];
    businessQuant?: BusinessQuantDividends | null;
    today?: string;
}): DividendSummary {
    const today = input.today ?? todayIso();
    const bq = input.businessQuant ?? null;
    const payouts = bq ? mergePayouts(input.payouts, bq.payouts) : input.payouts;
    const paid = payouts.filter((p) => p.exDate <= today);
    const frequency = dividendFrequency(paid);
    const since = isoFromDay(dayNumber(today) - 365);
    let trailing = paid.filter((p) => p.exDate > since);
    if (frequency && trailing.length > frequency) trailing = trailing.slice(0, frequency);
    const ttmAmount = trailing.reduce((sum, p) => sum + p.amount, 0);
    const price = input.price;
    const ttmYield = price ? (ttmAmount / price) * 100 : null;
    const latest = paid[0];
    const forwardYield = price && latest && frequency && trailing.length ? ((latest.amount * frequency) / price) * 100 : null;
    const check = bq && bq.ttmAmount !== null && input.source !== 'businessquant' && ttmAmount > 0
        ? { ttmAmount: bq.ttmAmount, agrees: Math.abs(bq.ttmAmount - ttmAmount) / ttmAmount <= 0.05 }
        : null;
    return {
        source: input.source,
        currency: input.currency,
        price,
        payouts,
        frequency,
        ttmAmount,
        ttmCount: trailing.length,
        ttmYield,
        forwardYield,
        next: nextExDate(payouts, frequency, today, bq?.nextExDate ?? null),
        check,
    };
}

// Yahoo's symbol for a stock page symbol: US share classes use a dash (BRK.B -> BRK-B)
export function yahooDividendSymbol(symbol: string): string | null {
    const upper = (symbol || '').trim().toUpperCase().replace('.', '-');
    return /^[A-Z][A-Z0-9-]{0,10}$/.test(upper) ? upper : null;
}
