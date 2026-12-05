import { describe, expect, it } from 'vitest';
import { exposureOf, weightsFromHoldings, SINGLE_STOCK_LIMIT } from '@/lib/exposure';

describe('look-through exposure (A10)', () => {
    // IBKR holds $1,000 of the stock and $4,000 cash; Schwab holds $10,000 of QQQI (5% the stock) and $500 cash
    const ibkr = { positions: { NVDA: 100_000 }, cashCents: 400_000 };
    const schwab = { positions: { QQQI: 1_000_000 }, cashCents: 50_000 };
    const weights = { QQQI: weightsFromHoldings([{ symbol: 'NVDA', weight: 5 }, { symbol: 'AAPL', weight: 8 }]) };

    it('adds the ETF share to the direct holding', () => {
        const e = exposureOf('nvda', ibkr, schwab, weights);
        expect(e.lookThroughCents).toBe(150_000); // $1,500
        expect(e.viaEtf).toEqual([{ etf: 'QQQI', weight: 0.05, cents: 50_000 }]);
        expect(e.totalAssetsCents).toBe(1_550_000);
        expect(e.lookThroughShare).toBeCloseTo(150_000 / 1_550_000);
    });

    it('judges the 15% rule on the IBKR account only', () => {
        const e = exposureOf('NVDA', ibkr, schwab, weights);
        expect(SINGLE_STOCK_LIMIT).toBe(0.15);
        expect(e.ibkrShare).toBeCloseTo(100_000 / 500_000); // 20%
        expect(e.overLimit).toBe(true);
        // a huge Schwab account changes the look-through share but not the rule
        const rich = exposureOf('NVDA', ibkr, { positions: { QQQI: 100_000_000 }, cashCents: 0 }, weights);
        expect(rich.ibkrShare).toBeCloseTo(0.2);
        expect(rich.overLimit).toBe(true);
        expect(rich.lookThroughShare!).toBeLessThan(0.15);
    });

    it('leaves option legs and cash out of the weights, and copes with no IBKR account', () => {
        expect(weightsFromHoldings([{ symbol: null, weight: -3 }, { symbol: 'MSFT', weight: 2 }])).toEqual({ MSFT: 0.02 });
        const e = exposureOf('NVDA', { positions: {}, cashCents: 0 }, schwab, weights);
        expect(e.ibkrShare).toBeNull();
        expect(e.overLimit).toBe(false);
        expect(e.lookThroughCents).toBe(50_000);
    });
});
