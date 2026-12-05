// Moving-average price alerts (issue #59). Finnhub's indicator endpoints need a paid plan, so the simple moving
// average is computed here from the stored Tiingo daily closes (market_daily_bars, lib/market/daily-bars.ts).

export const SMA_PERIODS = [20, 50, 100, 200] as const;
export type SmaPeriod = (typeof SMA_PERIODS)[number];
export const isSmaPeriod = (value: unknown): value is SmaPeriod => SMA_PERIODS.includes(value as SmaPeriod);

export type Side = 'ABOVE' | 'BELOW';

// Mean of the last `period` closes; null until there are that many
export function sma(closes: readonly number[], period: number): number | null {
    if (!Number.isInteger(period) || period < 1 || closes.length < period) return null;
    let sum = 0;
    for (let i = closes.length - period; i < closes.length; i++) sum += closes[i];
    return sum / period;
}

// Which side of the average the price is on. Exactly on it is neither, so it keeps whatever side came before.
export const sideOf = (price: number, average: number): Side | null =>
    price > average ? 'ABOVE' : price < average ? 'BELOW' : null;

// TradingView's "crossing up/down": the previous check saw the price on the other side and this one sees it on the
// alert's side. Unlike a fixed-price alert, a price that is already past the average when the alert is set waits
// for the next cross instead of firing at once. No previous side yet means no cross.
export const hasCrossed = (condition: Side, lastSide: Side | null | undefined, price: number, average: number) =>
    !!lastSide && lastSide !== condition && sideOf(price, average) === condition;
