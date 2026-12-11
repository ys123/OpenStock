// R30: the period table under the watch chart, one row per symbol: after-tax total return over the window, the same
// a year, the deepest fall from a high (with its dates), annualized volatility and the trailing 12 months' after-tax
// distributions as a share of the last price. Pure; everything comes from the R27 series (lib/chart/series.ts).

import type { ChartPoint, DividendMarker, SplitMarker } from '@/lib/chart/series';
import { addDays } from '@/lib/nyse-calendar';

export const TRADING_DAYS = 252;
export const MIN_ANNUALIZE_YEARS = 1; // "1 year" ends a day short of 365.25 days, hence the small allowance below; a shorter window shows no annualized figure: a few weeks scaled up says little
const MIN_RETURNS = 10;

export type Drawdown = { value: number; peak: string; trough: string }; // value <= 0, e.g. -0.18
export type PeriodStats = {
    symbol: string;
    from: string;
    to: string;
    totalReturn: number;          // after tax, e.g. 0.12
    annualized: number | null;
    maxDrawdown: Drawdown | null;
    volatility: number | null;    // annualized standard deviation of daily log returns
    distYield: number | null;     // last 12 months, after withholding, over the last price
};

/** The deepest fall from a running high of `values`, with the high's date and the low's date. null when it never falls. */
export function maxDrawdown(points: readonly { date: string; value: number }[]): Drawdown | null {
    let peak = points[0];
    let worst: Drawdown | null = null;
    for (const p of points) {
        if (!peak || p.value > peak.value) { peak = p; continue; }
        const dd = p.value / peak.value - 1;
        if (dd < 0 && (!worst || dd < worst.value)) worst = { value: dd, peak: peak.date, trough: p.date };
    }
    return worst;
}

/** Annualized volatility of daily log returns; null with fewer than ten returns. */
export function volatility(values: readonly number[]): number | null {
    const r: number[] = [];
    for (let i = 1; i < values.length; i++) if (values[i - 1] > 0 && values[i] > 0) r.push(Math.log(values[i] / values[i - 1]));
    if (r.length < MIN_RETURNS) return null;
    const mean = r.reduce((s, x) => s + x, 0) / r.length;
    const variance = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
    return Math.sqrt(variance) * Math.sqrt(TRADING_DAYS);
}

/**
 * Stats for one symbol over `window` (daily points of the chart's window, already cut). Total return, drawdown and
 * volatility on the after-tax total-return line; the distribution rate from cash amounts paid in the 12 months to the
 * window's end, after withholding: the share the ledger shows kept where it has one (R47), else 1 − `w`.
 */
export function periodStats(symbol: string, window: readonly ChartPoint[], dividends: readonly DividendMarker[], w: number, splits: readonly SplitMarker[] = []): PeriodStats | null {
    if (window.length < 2) return null;
    const a = window[0];
    const b = window[window.length - 1];
    const totalReturn = b.trPost / a.trPost - 1;
    const years = (Date.parse(b.date) - Date.parse(a.date)) / (365.25 * 86_400_000);
    const since = addDays(b.date, -365);
    // Dividend markers are cash per share as paid then; the price is split-adjusted, so a payment before a split in the
    // window is restated in today's shares (a 2:1 split halves it), or the yield would double across the split
    const later = (date: string) => splits.reduce((f, x) => (x.date > date && x.date <= b.date && x.ratio > 0 ? f * x.ratio : f), 1);
    const paid = dividends.filter((d) => d.date > since && d.date <= b.date).reduce((s, d) => s + (d.amount / later(d.date)) * (d.keep ?? 1 - w), 0);
    return {
        symbol,
        from: a.date,
        to: b.date,
        totalReturn,
        annualized: years >= MIN_ANNUALIZE_YEARS - 0.01 ? (1 + totalReturn) ** (1 / years) - 1 : null,
        maxDrawdown: maxDrawdown(window.map((p) => ({ date: p.date, value: p.trPost }))),
        volatility: volatility(window.map((p) => p.trPost)),
        distYield: b.price > 0 ? paid / b.price : null,
    };
}
