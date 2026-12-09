// Price alerts (R21): only "reaches a price" remains. Moving-average alerts saved before R21 are kept in the list,
// marked retired, and never fire: a cross of an average is a timing signal, which this app no longer offers.

export type AlertLike = { target?: 'PRICE' | 'SMA' | string; condition: 'ABOVE' | 'BELOW'; targetPrice: number; triggered?: boolean; active?: boolean };

/** A moving-average alert from before R21. */
export const isRetiredAlert = (alert: Pick<AlertLike, 'target'>) => alert.target === 'SMA';

/** Whether an alert fires at `price`. The one rule any future checker must use: a retired alert never fires. */
export function alertFires(alert: AlertLike, price: number): boolean {
    if (isRetiredAlert(alert) || alert.triggered || alert.active === false) return false;
    if (!Number.isFinite(price) || price <= 0) return false;
    return alert.condition === 'ABOVE' ? price >= alert.targetPrice : price <= alert.targetPrice;
}
