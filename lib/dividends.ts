// Dividend history, trailing and forward yield and the next ex-dividend date, built from Tiingo's daily bars (divCash
// on each ex-date). Tiingo has no pay dates. Pure functions; the fetching lives in lib/actions/dividends.actions.ts.

export type Payout = {
    exDate: string; // YYYY-MM-DD, exchange-local
    payDate: string | null;
    amount: number; // cash per share, in the listing currency
};

export type DividendFrequency = 52 | 12 | 4 | 2 | 1;

export type NextExDate = { date: string; estimated: boolean; amount: number | null };

export type DividendSummary = {
    source: 'tiingo';
    currency: string;
    price: number | null;
    payouts: Payout[]; // newest first
    frequency: DividendFrequency | null;
    ttmAmount: number; // cash with an ex-date in the last 12 months
    ttmCount: number;
    ttmYield: number | null; // percent
    forwardYield: number | null; // latest payout x payouts a year, over price, in percent
    next: NextExDate | null;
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

const DAY_MS = 86_400_000;

const dayNumber = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS;
const isoFromDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const todayIso = (now = new Date()) => now.toISOString().slice(0, 10);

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

// The next ex-date: one already in the data (or declared and passed in) wins; otherwise the last ex-date plus the
// typical gap, marked estimated. A payer that has skipped more than two of its usual dates is treated as having stopped.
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

// Everything the card and the watchlist show. Trailing = ex-dates in the last 365 days that have passed, capped at
// one year's worth of payouts so a monthly payer whose dates drift isn't counted thirteen times.
export function summarizeDividends(input: {
    source: DividendSummary['source'];
    currency: string;
    price: number | null;
    payouts: Payout[];
    today?: string;
}): DividendSummary {
    const today = input.today ?? todayIso();
    const payouts = input.payouts;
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
        next: nextExDate(payouts, frequency, today),
    };
}
