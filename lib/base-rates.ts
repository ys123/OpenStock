// Base rates for "the price went below what I paid" (T5). A port of part A of reference/base_rates.py: buy at any
// day's close, then look at the next h sessions. Descriptive only: it says how often a dip after buying is normal,
// never when to buy.
//
//   touch5 / touch21     share of days whose next 5 / 21 sessions had a low below the buy price
//   below21 / below252   share of days still closing below the buy price 21 / 252 sessions later
//   medianMae21          median of (lowest low in the next 21 sessions / buy price - 1)
//
// A horizon is left out (null) when the history is not longer than the horizon plus 50 sessions, as in the Python.
// Under 300 sessions of history there is no result at all.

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
};

export const MIN_HISTORY = 300;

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

export function baseRates(bars: RateBar[]): BaseRates | null {
    const usable = bars.filter((b) => b.close > 0 && b.low > 0);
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
