import { describe, expect, it } from 'vitest';
import { shadowAt, shadowValueAt, hasStockFills, type ShadowEntry, type ShadowInput } from '@/lib/review/shadow-portfolio';
import { valueAt } from '@/lib/review/annual';

const P: Record<string, Record<string, number>> = {
    QQQI: { '2026-12-01': 50, '2026-12-02': 50, '2026-12-09': 52, '2026-12-15': 51, '2026-12-31': 53 },
    SCHD: { '2026-12-01': 25, '2026-12-09': 26, '2026-12-15': 27, '2026-12-31': 28 },
    NVDA: { '2026-12-01': 100, '2026-12-02': 100, '2026-12-31': 110 },
};
const close = (s: string, d: string) => {
    const k = P[s] && Object.keys(P[s]).filter((x) => x <= d).sort().at(-1);
    return k ? P[s][k] : null;
};
const ETFS = new Set(['QQQI', 'SCHD']);
const input = (entries: ShadowEntry[], extra: Partial<ShadowInput> = {}): ShadowInput => ({
    entries, isEtf: (s) => ETFS.has(s), close, dividends: () => [], basketAt: () => [{ symbol: 'QQQI', weight: 10_000 }], withholding: 0.3, ...extra,
});
const deposit = (date: string, usd: number, account: 'schwab' | 'ibkr' = 'schwab'): ShadowEntry => ({ account, kind: 'cash_flow', date, amountCents: usd * 100, type: 'deposit' });
const fill = (account: 'schwab' | 'ibkr', date: string, symbol: string, qty: number, price: number, fees = 0): ShadowEntry => ({ account, kind: 'fill', date, symbol, qty, amountCents: -Math.round(qty * price * 100) - fees });

describe('shadow portfolio (R38)', () => {
    it('B123: one month by hand: deposit 1,000, ETF 500, stock 500, a mid-month distribution', () => {
        const entries: ShadowEntry[] = [
            deposit('2026-12-01', 1000),
            fill('schwab', '2026-12-01', 'QQQI', 10, 50),     // $500 of QQQI
            fill('ibkr', '2026-12-02', 'NVDA', 5, 100),        // $500 of a stock
            // real: 10 QQQI pay $5.00 gross, $1.50 NRA → $3.50 net = $0.35 a share
            { account: 'schwab', kind: 'cash_flow', date: '2026-12-15', amountCents: 500, type: 'distribution', symbol: 'QQQI' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-12-15', amountCents: -150, type: 'other', symbol: 'QQQI', action: 'NRA Tax Adj' },
        ];
        const s = shadowAt(input(entries), '2026-12-31');
        // the stock's $500 buys QQQI at the 12-02 close (50): 10 more shares → 20 QQQI
        expect(s.shares.QQQI).toBeCloseTo(20, 9);
        // the shadow's 20 shares get $0.35 each = $7.00; the real account got $3.50
        expect(s.cashCents).toBeCloseTo(700, 6);
        // month-end value: 20 × 53 + 7.00 = 1,067.00
        expect(Math.abs(shadowValueAt(input(entries), '2026-12-31')! - 106_700)).toBeLessThan(1);
        // the real account: 10 × 53 + 5 × 110 + 3.50 = 1,083.50
        expect(valueAt(entries.map((e) => ({ ...e, date: e.date })), '2026-12-31', close)).toBe(108_350);
    });

    it('B124: with only ETF trades the shadow values the same as the real accounts every day', () => {
        const entries: ShadowEntry[] = [
            deposit('2026-12-01', 1000), fill('schwab', '2026-12-01', 'QQQI', 10, 50, 0), fill('schwab', '2026-12-09', 'SCHD', 7, 26),
            { account: 'schwab', kind: 'cash_flow', date: '2026-12-15', amountCents: 500, type: 'distribution', symbol: 'QQQI' },
            { account: 'schwab', kind: 'cash_flow', date: '2026-12-15', amountCents: -150, type: 'other', symbol: 'QQQI', action: 'NRA Tax Adj' },
        ];
        expect(hasStockFills(entries, (s) => ETFS.has(s))).toBe(false);
        for (const d of ['2026-12-01', '2026-12-02', '2026-12-09', '2026-12-15', '2026-12-20', '2026-12-31']) {
            expect(shadowValueAt(input(entries), d)).toBe(valueAt(entries, d, close));
        }
    });

    it('B125: with two ETFs in the shadow, stock money is split by their market value at that moment', () => {
        const entries: ShadowEntry[] = [
            deposit('2026-12-01', 2000),
            fill('schwab', '2026-12-01', 'QQQI', 10, 50),   // 500 of QQQI
            fill('schwab', '2026-12-01', 'SCHD', 20, 25),   // 500 of SCHD (at 12-09 closes: 520 and 520)
            fill('ibkr', '2026-12-09', 'NVDA', 4, 100),     // 400 of stock, on 12-09
        ];
        const s = shadowAt(input(entries), '2026-12-09');
        // at 12-09: QQQI 10 × 52 = 520, SCHD 20 × 26 = 520 → 50/50: 200 each
        expect(s.shares.QQQI).toBeCloseTo(10 + 200 / 52, 9);
        expect(s.shares.SCHD).toBeCloseTo(20 + 200 / 26, 9);
        expect(s.shares.NVDA).toBeUndefined();
    });

    it('a stock sell takes the same cash out of the shadow ETFs; an ETF only the shadow holds is paid from Tiingo after withholding', () => {
        const entries: ShadowEntry[] = [
            deposit('2026-12-01', 500, 'ibkr'),
            fill('ibkr', '2026-12-02', 'NVDA', 5, 100),
            { account: 'ibkr', kind: 'fill', date: '2026-12-31', symbol: 'NVDA', qty: -5, amountCents: 55_000 },
        ];
        const withDiv = input(entries, { dividends: (s) => (s === 'QQQI' ? [{ date: '2026-12-15', perShare: 0.5 }] : []) });
        const before = shadowAt(withDiv, '2026-12-30');
        expect(before.shares.QQQI).toBeCloseTo(10, 9);
        expect(before.cashCents).toBeCloseTo(10 * 0.5 * 0.7 * 100, 6); // $3.50 after 30%
        const after = shadowAt(withDiv, '2026-12-31');
        // the real sell brings in $550; the shadow sells $550 of QQQI at 53
        expect(after.shares.QQQI).toBeCloseTo(10 - 550 / 53, 9);
    });
});

describe('the yearly columns (R38)', () => {
    it('real minus shadow per year, only when there are stock fills', async () => {
        const { annualReview } = await import('@/lib/review/annual');
        const entries: ShadowEntry[] = [deposit('2026-12-01', 1000), fill('schwab', '2026-12-01', 'QQQI', 10, 50), fill('ibkr', '2026-12-02', 'NVDA', 5, 100)];
        const shadow = input(entries);
        const r = annualReview({ entries, close, today: '2027-01-04', shadowValue: (d) => shadowValueAt(shadow, d) });
        expect(r.hasStocks).toBe(true);
        const y = r.years.find((x) => x.year === 2026)!;
        // 12-31: real 10 × 53 + 5 × 110 = 1,080; shadow 20 × 53 = 1,060
        expect(y.shadow!.valueDiffCents).toBe(2_000);
        expect(y.shadow!.xirrDiff!).toBeGreaterThan(0);
        expect(annualReview({ entries, close, today: '2027-01-04' }).years[0].shadow).toBeUndefined();
    });
});
