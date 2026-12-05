// Base rates for "the price went below what I paid" (T5). A port of part A of reference/base_rates.py: buy at any
// day's close, then look at the next h sessions. Descriptive only: it says how often a dip after buying is normal,
// never when to buy.
//
//   touch5 / touch21     share of days whose next 5 / 21 sessions had a low below the buy price
//   below21 / below252   share of days still closing below the buy price 21 / 252 sessions later
//   medianMae21          median of (lowest low in the next 21 sessions / buy price - 1)
//
// A horizon is left out (null) when the history is not longer than the horizon plus 50 sessions, as in the Python.
// Under 300 sessions of history baseRates() gives nothing; estimatedBaseRates() (R5, A15) then converts QQQ's rates:
// with k = the stock's volatility over its own sessions / QQQ's over the same sessions, "the stock dips more than d"
// is read as "QQQ dips more than d/k". So touch* and below* (d = 0) are QQQ's, and medianMae21 is k times QQQ's.
// Under 10 sessions there is nothing.

export type RateBar = { date: string; close: number; low: number; splitFactor?: number };
export type BaseRates = {
    touch5: number | null;
    touch21: number | null;
    below21: number | null;
    below252: number | null;
    medianMae21: number | null;
    n: number;
    from: string;
    to: string;
    /** Set when converted from QQQ: k and the number of the stock's own sessions it came from. */
    estimate?: { k: number; sessions: number; reference: string };
};

export const MIN_HISTORY = 300;
export const MIN_ESTIMATE_HISTORY = 10;
export const REFERENCE_SYMBOL = 'QQQ';

const mean = (xs: boolean[]) => xs.reduce((s, x) => s + (x ? 1 : 0), 0) / xs.length;
// statistics.median: the middle value, or the mean of the two middle values
const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Unadjusted closes and lows, like the reference CSV. A split would look like a crash, so prices before a split are
// divided by the split factor (bars with splitFactor 1, the usual case, are left exactly as they are).
function splitAdjusted(bars: RateBar[]) {
    const sorted = [...bars].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const C = new Array<number>(sorted.length);
    const L = new Array<number>(sorted.length);
    let factor = 1;
    for (let i = sorted.length - 1; i >= 0; i--) {
        C[i] = sorted[i].close / factor;
        L[i] = sorted[i].low / factor;
        const f = sorted[i].splitFactor ?? 1;
        if (f > 0 && f !== 1) factor *= f;
    }
    return { sorted, C, L };
}

function horizon(C: number[], L: number[], h: number) {
    const n = C.length;
    if (n <= h + 50) return null;
    const below: boolean[] = [];
    const touch: boolean[] = [];
    const mae: number[] = [];
    for (let i = 0; i < n - h; i++) {
        const e = C[i];
        let mn = Infinity;
        for (let j = i + 1; j <= i + h; j++) if (L[j] < mn) mn = L[j];
        below.push(C[i + h] < e);
        touch.push(mn < e);
        mae.push(mn / e - 1);
    }
    return { below: mean(below), touch: mean(touch), mae: median(mae) };
}

// Share of buy days whose next h sessions had a low more than `dip` (0.05 = 5%) below the buy price
function touchBeyond(C: number[], L: number[], h: number, dip: number) {
    const n = C.length;
    if (n <= h + 50) return null;
    let hits = 0;
    for (let i = 0; i < n - h; i++) {
        const bar = C[i] * (1 - dip);
        let mn = Infinity;
        for (let j = i + 1; j <= i + h; j++) if (L[j] < mn) mn = L[j];
        if (mn < bar) hits++;
    }
    return hits / (n - h);
}

const usableBars = (bars: RateBar[]) => bars.filter((b) => b.close > 0 && b.low > 0);

const stdev = (xs: number[]) => {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};

/**
 * k = σ_s / σ_q: the stock's daily log-return volatility over all its sessions divided by the reference's over the
 * same dates (annualizing both by √252 cancels out). Null under 10 sessions or when the dates barely overlap.
 */
export function volatilityRatio(stock: RateBar[], reference: RateBar[]): number | null {
    const s = splitAdjusted(usableBars(stock));
    if (s.sorted.length < MIN_ESTIMATE_HISTORY) return null;
    const r = splitAdjusted(usableBars(reference));
    const refClose = new Map(r.sorted.map((b, i) => [b.date, r.C[i]]));
    const rs: number[] = [];
    const rq: number[] = [];
    for (let i = 1; i < s.sorted.length; i++) {
        const q0 = refClose.get(s.sorted[i - 1].date);
        const q1 = refClose.get(s.sorted[i].date);
        if (!q0 || !q1) continue;
        rs.push(Math.log(s.C[i] / s.C[i - 1]));
        rq.push(Math.log(q1 / q0));
    }
    if (rs.length < MIN_ESTIMATE_HISTORY - 1) return null;
    const sq = stdev(rq);
    return sq > 0 ? stdev(rs) / sq : null;
}

/** The reference's share of buys that dipped more than `dip` within h sessions, read for a stock k times as volatile. */
export function scaledTouch(reference: RateBar[], k: number, h: number, dip: number): number | null {
    const { C, L } = splitAdjusted(usableBars(reference));
    return touchBeyond(C, L, h, dip / k);
}

/** A15: a stock with 10 to 299 sessions, converted from the reference's own base rates by volatility. */
export function estimatedBaseRates(stock: RateBar[], reference: RateBar[], referenceSymbol = REFERENCE_SYMBOL): BaseRates | null {
    const own = usableBars(stock);
    if (own.length < MIN_ESTIMATE_HISTORY || own.length >= MIN_HISTORY) return null;
    const ref = baseRates(reference);
    const k = volatilityRatio(own, reference);
    if (!ref || k === null) return null;
    const dates = own.map((b) => b.date).sort();
    return {
        touch5: ref.touch5,
        touch21: ref.touch21,
        below21: ref.below21,
        below252: ref.below252,
        medianMae21: ref.medianMae21 === null ? null : ref.medianMae21 * k,
        n: ref.n,
        from: dates[0],
        to: dates[dates.length - 1],
        estimate: { k, sessions: own.length, reference: referenceSymbol },
    };
}

export function baseRates(bars: RateBar[]): BaseRates | null {
    const usable = usableBars(bars);
    if (usable.length < MIN_HISTORY) return null;
    const { sorted, C, L } = splitAdjusted(usable);
    const w = horizon(C, L, 5);
    const m = horizon(C, L, 21);
    const y = horizon(C, L, 252);
    return {
        touch5: w?.touch ?? null,
        touch21: m?.touch ?? null,
        below21: m?.below ?? null,
        below252: y?.below ?? null,
        medianMae21: m?.mae ?? null,
        n: sorted.length,
        from: sorted[0].date,
        to: sorted[sorted.length - 1].date,
    };
}
