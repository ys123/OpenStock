// R28: "this week's limit" on the decision chart comes from the order card's own result, never worked out again.
// The ETF card (components/calculator/Calculator.tsx, on /plan and the Overview) keeps every input on the client, so
// it leaves its current limits here in the browser each time it computes them; the chart reads them for the same
// symbol and only while the buy is still ahead. A stock's limit is worked out on the server with the same function as
// its order card (stockOrderLimit in lib/order-calc.ts).

export const CARD_LIMITS_KEY = 'openstock.card-limits.v1';

export type CardLimits = {
    symbol: string;
    buyDate: string;  // the card's next buy (New York date)
    limits: number[]; // cents, leg 1 first
    computedOn: string; // New York date the card worked them out
};

export function parseCardLimits(raw: unknown): CardLimits | null {
    const x = raw as Partial<CardLimits> | null;
    if (!x || typeof x !== 'object' || typeof x.symbol !== 'string' || typeof x.buyDate !== 'string' || typeof x.computedOn !== 'string') return null;
    if (!Array.isArray(x.limits) || !x.limits.length || x.limits.some((c) => !Number.isInteger(c) || c <= 0)) return null;
    return { symbol: x.symbol, buyDate: x.buyDate, limits: x.limits, computedOn: x.computedOn };
}

/** The limits to draw for `symbol` today, in dollars: the card's own, while its buy date is today or later and it
 *  worked them out today (so the close they use is today's reference). [] otherwise. */
export function limitsFor(stored: CardLimits | null, symbol: string, today: string): number[] {
    if (!stored || stored.symbol !== symbol || stored.buyDate < today || stored.computedOn !== today) return [];
    return stored.limits.map((c) => c / 100);
}

export function readCardLimits(): CardLimits | null {
    try {
        return parseCardLimits(JSON.parse(localStorage.getItem(CARD_LIMITS_KEY) ?? 'null'));
    } catch {
        return null;
    }
}

export function publishCardLimits(value: CardLimits | null) {
    try {
        if (value) localStorage.setItem(CARD_LIMITS_KEY, JSON.stringify(value));
        else localStorage.removeItem(CARD_LIMITS_KEY);
    } catch { /* storage off */ }
}
