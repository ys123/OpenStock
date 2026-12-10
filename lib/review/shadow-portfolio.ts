// Shadow portfolio (R38, requirements §10): the same money, all in ETFs. Measures what buying stocks did, against
// spending that money on the plan's ETFs instead. Pure: entries, closes, dividends and the basket come in.
//
//   - Deposits and withdrawals: the same dates and amounts as the real accounts (both together).
//   - ETF buys and sells: the same as the real ones (same day, shares and cash).
//   - A stock buy: the same cash buys ETFs at that day's close, split by the ETFs' market value in the shadow at that
//     moment (by the basket's target weights when the shadow holds no ETF yet), fractional shares, no commission.
//   - A stock sell: the same cash comes from selling ETFs at that day's close, split the same way.
//   - Distributions: an ETF the real account holds pays the shadow what it paid the real account per share (the
//     ledger's distribution and withholding on that day ÷ the real shares held). An ETF only the shadow holds pays
//     Tiingo's divCash × (1 − withholding rate) on its ex-date.
//   - Distribution cash the shadow has beyond the real account's goes into ETFs with the next buy (ETF or stock).

import type { LedgerAccount } from '@/lib/ledger/types';
import type { EtfTarget } from '@/lib/policy';
import { isWithholding } from '@/lib/ledger/value';

export type ShadowEntry = {
    account: LedgerAccount;
    kind: 'fill' | 'cash_flow';
    date: string;
    amountCents: number;
    symbol?: string;
    qty?: number;
    type?: string;
    action?: string;
};

export type ShadowInput = {
    entries: readonly ShadowEntry[];
    isEtf: (symbol: string) => boolean;
    close: (symbol: string, date: string) => number | null;
    /** ETF ex-dates with divCash per share, for ETFs the real ledger never received a distribution from */
    dividends: (symbol: string) => readonly { date: string; perShare: number }[];
    basketAt: (date: string) => readonly EtfTarget[];
    withholding: number;
};

export type ShadowState = { date: string; shares: Record<string, number>; cashCents: number };

type Step =
    | { date: string; order: number; kind: 'cash'; cents: number }
    | { date: string; order: number; kind: 'etf'; symbol: string; qty: number; cents: number }
    | { date: string; order: number; kind: 'stock'; cents: number }   // the real cash effect: negative = a buy
    | { date: string; order: number; kind: 'real-dist'; symbol: string; cents: number }
    | { date: string; order: number; kind: 'tiingo-dist'; symbol: string; perShare: number };

const up = (s?: string) => (s ?? '').toUpperCase();

/** True when any fill is a stock: without one the shadow is the real portfolio. */
export const hasStockFills = (entries: readonly ShadowEntry[], isEtf: (s: string) => boolean) =>
    entries.some((e) => e.kind === 'fill' && !!e.symbol && !!e.qty && !isEtf(up(e.symbol)));

function realSharesOn(entries: readonly ShadowEntry[], symbol: string, date: string): number {
    let q = 0;
    for (const e of entries) if (e.kind === 'fill' && up(e.symbol) === symbol && e.date <= date) q += e.qty ?? 0;
    return q;
}

/** The shadow after every entry up to and including `date`. */
export function shadowAt(input: ShadowInput, date: string): ShadowState {
    const entries = [...input.entries].sort((a, b) => a.date.localeCompare(b.date));
    const realDistSymbols = new Set(entries.filter((e) => e.kind === 'cash_flow' && e.type === 'distribution' && e.symbol).map((e) => up(e.symbol)));

    const steps: Step[] = [];
    for (const e of entries) {
        if (e.date > date) continue;
        const symbol = up(e.symbol);
        if (e.kind === 'fill') {
            if (!symbol || !e.qty) { steps.push({ date: e.date, order: 1, kind: 'cash', cents: e.amountCents }); continue; }
            if (input.isEtf(symbol)) steps.push({ date: e.date, order: 1, kind: 'etf', symbol, qty: e.qty, cents: e.amountCents });
            else steps.push({ date: e.date, order: 2, kind: 'stock', cents: e.amountCents });
        } else if (symbol && input.isEtf(symbol) && (e.type === 'distribution' || isWithholding(e.action ?? ''))) {
            steps.push({ date: e.date, order: 0, kind: 'real-dist', symbol, cents: e.amountCents });
        } else if (symbol && !input.isEtf(symbol) && (e.type === 'distribution' || isWithholding(e.action ?? ''))) {
            // a stock's dividend: the shadow doesn't hold the stock, so it doesn't get it
            continue;
        } else {
            steps.push({ date: e.date, order: 0, kind: 'cash', cents: e.amountCents });
        }
    }
    // Ex-dates for ETFs the real ledger never paid on: added for every ETF the basket or the ledger names
    const etfs = new Set<string>([
        ...entries.filter((e) => e.kind === 'fill' && e.symbol && input.isEtf(up(e.symbol))).map((e) => up(e.symbol)),
        ...entries.flatMap((e) => input.basketAt(e.date).map((t) => up(t.symbol))),
    ]);
    for (const s of etfs) {
        if (realDistSymbols.has(s)) continue;
        for (const d of input.dividends(s)) if (d.date <= date && d.perShare > 0) steps.push({ date: d.date, order: 0, kind: 'tiingo-dist', symbol: s, perShare: d.perShare });
    }
    steps.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);

    const shares: Record<string, number> = {};
    let cash = 0;
    let realCash = 0;
    // real distributions per symbol and day, to turn into an amount per real share
    const realDist = new Map<string, number>();
    for (const s of steps) if (s.kind === 'real-dist') realDist.set(`${s.symbol}|${s.date}`, (realDist.get(`${s.symbol}|${s.date}`) ?? 0) + s.cents);
    const paid = new Set<string>();

    const weights = (d: string): [string, number][] => {
        const held = Object.entries(shares).filter(([, q]) => q > 1e-12);
        const values = held.map(([sym, q]) => [sym, q * (input.close(sym, d) ?? 0)] as [string, number]).filter(([, v]) => v > 0);
        const total = values.reduce((t, [, v]) => t + v, 0);
        if (total > 0) return values.map(([sym, v]) => [sym, v / total]);
        const basket = input.basketAt(d).filter((t) => t.weight > 0);
        const sum = basket.reduce((t, x) => t + x.weight, 0);
        return sum > 0 ? basket.map((t) => [up(t.symbol), t.weight / sum]) : [];
    };
    const spend = (d: string, cents: number) => {
        // cents > 0: buy ETFs for that much; < 0: sell that much
        for (const [sym, w] of weights(d)) {
            const p = input.close(sym, d);
            if (!p) continue;
            shares[sym] = (shares[sym] ?? 0) + (cents * w) / 100 / p;
        }
        cash -= cents;
    };

    for (const s of steps) {
        if (s.kind === 'cash') { cash += s.cents; realCash += s.cents; continue; }
        if (s.kind === 'real-dist') {
            realCash += s.cents;
            const key = `${s.symbol}|${s.date}`;
            if (paid.has(key)) continue;
            paid.add(key);
            const real = realSharesOn(entries, s.symbol, s.date);
            if (real > 0) cash += (realDist.get(key)! / real) * (shares[s.symbol] ?? 0);
            continue;
        }
        if (s.kind === 'tiingo-dist') { cash += s.perShare * (1 - input.withholding) * (shares[s.symbol] ?? 0) * 100; continue; }
        // a buy: first put the shadow's extra distribution cash to work, then mirror or replace the fill
        const isBuy = s.kind === 'etf' ? s.qty > 0 : s.cents < 0;
        const extra = cash - realCash;
        if (isBuy && extra > 0.5) spend(s.date, extra);
        if (s.kind === 'etf') {
            shares[s.symbol] = (shares[s.symbol] ?? 0) + s.qty;
            cash += s.cents;
            realCash += s.cents;
        } else {
            realCash += s.cents;
            spend(s.date, -s.cents);
        }
    }
    for (const k of Object.keys(shares)) if (Math.abs(shares[k]) < 1e-12) delete shares[k];
    return { date, shares, cashCents: cash };
}

/** Shares × close + cash, in cents; null when an ETF has no price. */
export function shadowValueAt(input: ShadowInput, date: string): number | null {
    const s = shadowAt(input, date);
    // rounded per holding like valueAt() in annual.ts, so an all-ETF ledger values to the cent the same both ways
    let v = Math.round(s.cashCents);
    for (const [sym, q] of Object.entries(s.shares)) {
        const p = input.close(sym, date);
        if (p === null) return null;
        v += Math.round(q * p * 100);
    }
    return v;
}
