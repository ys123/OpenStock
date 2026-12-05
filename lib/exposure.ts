// Look-through exposure to one stock (T7). The single-stock rule does not change: at most 15% of the IBKR account's
// total assets, worked out on the IBKR account alone. The look-through share across all assets is shown next to it
// as a reference only; it never raises a reminder or blocks anything.
//
//   IBKR share        = IBKR direct market value / IBKR total (positions + cash)
//   look-through      = direct market value (both accounts) + Σ ETF market value × the stock's weight in that ETF
//   look-through share = look-through / (both accounts' positions + cash)
//
// ETF weights are the fund's stock holdings only (Alpha Vantage ETF_PROFILE `holdings`): a covered-call fund's option
// legs and its cash are not counted.

import { DEFAULT_SINGLE_STOCK_LIMIT } from '@/lib/policy';

// Only the default: the limit in force comes from the investment policy version in force (R1), so changing it waits
// out the cooling-off period like any other rule.
export const SINGLE_STOCK_LIMIT = DEFAULT_SINGLE_STOCK_LIMIT;

export type Account = { positions: Record<string, number>; cashCents: number }; // symbol -> market value in cents
export type EtfWeights = Record<string, Record<string, number>>;                // ETF -> stock -> weight (0.05 = 5%)

export type Exposure = {
    symbol: string;
    ibkrDirectCents: number;
    ibkrTotalCents: number;
    ibkrShare: number | null;      // null with an empty IBKR account
    limit: number;                 // the single-stock limit applied (policy in force)
    overLimit: boolean;            // the limit, IBKR only
    directCents: number;           // IBKR + Schwab direct
    viaEtfCents: number;
    viaEtf: { etf: string; weight: number; cents: number }[];
    lookThroughCents: number;
    totalAssetsCents: number;
    lookThroughShare: number | null;
};

const total = (a: Account) => Object.values(a.positions).reduce((s, v) => s + v, 0) + a.cashCents;

export function exposureOf(rawSymbol: string, ibkr: Account, schwab: Account, weights: EtfWeights, limit: number = SINGLE_STOCK_LIMIT): Exposure {
    const symbol = rawSymbol.toUpperCase();
    const ibkrDirectCents = ibkr.positions[symbol] ?? 0;
    const ibkrTotalCents = total(ibkr);
    const ibkrShare = ibkrTotalCents > 0 ? ibkrDirectCents / ibkrTotalCents : null;
    const directCents = ibkrDirectCents + (schwab.positions[symbol] ?? 0);

    const etfValue: Record<string, number> = {};
    for (const account of [ibkr, schwab]) {
        for (const [s, v] of Object.entries(account.positions)) if (weights[s]) etfValue[s] = (etfValue[s] ?? 0) + v;
    }
    const viaEtf = Object.entries(etfValue)
        .map(([etf, value]) => {
            const weight = weights[etf][symbol] ?? 0;
            return { etf, weight, cents: Math.round(value * weight) };
        })
        .filter((x) => x.weight > 0)
        .sort((a, b) => b.cents - a.cents);
    const viaEtfCents = viaEtf.reduce((s, x) => s + x.cents, 0);
    const lookThroughCents = directCents + viaEtfCents;
    const totalAssetsCents = ibkrTotalCents + total(schwab);
    return {
        symbol,
        ibkrDirectCents,
        ibkrTotalCents,
        ibkrShare,
        limit,
        overLimit: ibkrShare !== null && ibkrShare > limit,
        directCents,
        viaEtfCents,
        viaEtf,
        lookThroughCents,
        totalAssetsCents,
        lookThroughShare: totalAssetsCents > 0 ? lookThroughCents / totalAssetsCents : null,
    };
}

/** Stock weights of one ETF from its profile holdings (percent, as lib/actions/fundamentals.helpers.ts gives them). */
export function weightsFromHoldings(holdings: { symbol: string | null; weight: number }[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const h of holdings) if (h.symbol && h.weight > 0) out[h.symbol.toUpperCase()] = (out[h.symbol.toUpperCase()] ?? 0) + h.weight / 100;
    return out;
}
