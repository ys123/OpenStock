import { describe, it, expect } from 'vitest';
import {
    formatPrice,
    isInternationalSymbol,
    listingExchange,
    formatMarketCapValue,
    formatChangePercent,
    getChangeColorClass,
    formatNumber,
} from '@/lib/utils';

describe('listingExchange', () => {
    it('names the exchange behind a Finnhub suffix, longest suffix first', () => {
        expect(listingExchange('2330.TW')).toBe('TWSE');
        expect(listingExchange('6488.TWO')).toBe('TPEX');
        expect(listingExchange('shel.l')).toBe('LSE');
        expect(listingExchange('RELIANCE.NS')).toBe('NSE');
        expect(listingExchange('AAPL')).toBeNull();
        expect(listingExchange('BRK.B')).toBeNull();
        expect(isInternationalSymbol('7203.T')).toBe(true);
        expect(isInternationalSymbol('QQQI')).toBe(false);
    });
});

describe('formatMarketCapValue', () => {
    it('returns N/A for invalid inputs', () => {
        expect(formatMarketCapValue(0)).toBe('N/A');
        expect(formatMarketCapValue(-100)).toBe('N/A');
        expect(formatMarketCapValue(NaN)).toBe('N/A');
        expect(formatMarketCapValue(Infinity)).toBe('N/A');
    });

    it('formats trillions', () => {
        expect(formatMarketCapValue(3.1e12)).toBe('$3.10T');
    });

    it('formats billions', () => {
        expect(formatMarketCapValue(900e9)).toBe('$900.00B');
    });

    it('formats millions', () => {
        expect(formatMarketCapValue(25e6)).toBe('$25.00M');
    });

    it('formats sub-million values', () => {
        expect(formatMarketCapValue(999999.99)).toBe('$999999.99');
    });
});

describe('formatPrice', () => {
    it('keeps two decimals for normal prices', () => {
        expect(formatPrice(1234.5)).toBe('$1,234.50');
        expect(formatPrice(0.53)).toBe('$0.53');
        expect(formatPrice(0)).toBe('$0.00');
    });

    it('keeps sub-cent prices visible', () => {
        expect(formatPrice(0.000012345)).toBe('$0.00001235');
        expect(formatPrice(0.0049)).toBe('$0.0049');
    });
});

describe('formatChangePercent', () => {
    it('returns empty string for undefined/null', () => {
        expect(formatChangePercent(undefined)).toBe('');
        expect(formatChangePercent(null as unknown as undefined)).toBe('');
    });

    it('formats positive change with + sign', () => {
        expect(formatChangePercent(2.5)).toBe('+2.50%');
    });

    it('formats negative change', () => {
        expect(formatChangePercent(-1.23)).toBe('-1.23%');
    });

    it('formats zero change', () => {
        expect(formatChangePercent(0)).toBe('0.00%');
    });
});

describe('getChangeColorClass', () => {
    it('returns gray for zero or undefined', () => {
        expect(getChangeColorClass(0)).toBe('text-gray-400');
        expect(getChangeColorClass(undefined)).toBe('text-gray-400');
    });

    it('returns green for positive', () => {
        expect(getChangeColorClass(1.5)).toBe('text-green-500');
    });

    it('returns red for negative', () => {
        expect(getChangeColorClass(-0.5)).toBe('text-red-500');
    });
});

describe('formatNumber', () => {
    // Finnhub's profile2 marketCapitalization is expressed in millions of USD,
    // which formatNumber scales up by 1e6.
    it('formats market caps (input in millions) into T/B/M/K suffixes', () => {
        expect(formatNumber(3_000_000)).toBe('3.00T'); // 3,000,000M => $3T
        expect(formatNumber(150_000)).toBe('150.00B'); // 150,000M => $150B
        expect(formatNumber(150)).toBe('150.00M'); // 150M => $150M
    });

    it('returns N/A for missing or non-finite market caps', () => {
        // Finnhub omits marketCapitalization for many symbols (e.g. ETFs); the
        // watchlist passes that value straight through, so it must not render "NaN".
        expect(formatNumber(undefined)).toBe('N/A');
        expect(formatNumber(null)).toBe('N/A');
        expect(formatNumber(NaN)).toBe('N/A');
        expect(formatNumber(Infinity)).toBe('N/A');
    });
});
