import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_POLICY, allocationVsTargets, defaultSymbol, effectiveAtFor, equalTargets, leavesPlaceholder, underweightHint,
    type PolicySettings, type PolicyVersion,
} from '@/lib/policy';

// R14: the five-ETF, 20%-each placeholder saved before R7
const legacy: PolicySettings = { ...DEFAULT_POLICY, etfTargets: equalTargets(['DIVO', 'JEPI', 'JEPQ', 'QQQI', 'SCHD']) };
const v = (version: number, settings: PolicySettings, at: string): PolicyVersion => ({ version, settings, reason: 'why', createdAt: at, effectiveAt: at });
const now = new Date('2026-12-06T12:00:00Z');

describe('legacy placeholder (R14)', () => {
    it('does not pick another ETF or show an underweight line when only QQQI is held (B37)', () => {
        const rows = allocationVsTargets(legacy.etfTargets, { QQQI: 1000_00 });
        expect(defaultSymbol(legacy, rows)).toBe('QQQI');
        expect(underweightHint(legacy, rows)).toBeNull();
        expect(defaultSymbol({ ...legacy, symbol: '' }, rows)).toBe('QQQI');
        // a real two-ETF basket still gets the hint
        const two: PolicySettings = { ...DEFAULT_POLICY, etfTargets: equalTargets(['QQQI', 'VOO']) };
        expect(underweightHint(two, allocationVsTargets(two.etfTargets, { QQQI: 1000_00 }))?.symbol).toBe('VOO');
    });

    it('replacing the placeholder takes effect at once; any other change waits (B38)', () => {
        const versions = [v(1, legacy, '2026-11-01T00:00:00Z')];
        expect(leavesPlaceholder(versions, now, DEFAULT_POLICY)).toBe(true);
        expect(effectiveAtFor(versions, now, DEFAULT_POLICY)).toEqual(now);
        // still the placeholder, only another setting changed: cooling-off as usual
        const ladder: PolicySettings = { ...legacy, orderType: 'ladder' };
        expect(leavesPlaceholder(versions, now, ladder)).toBe(false);
        expect(effectiveAtFor(versions, now, ladder).toISOString()).toBe('2026-12-13T12:00:00.000Z');
        // once QQQI 100% is in force, the next change waits again
        const after = [...versions, v(2, DEFAULT_POLICY, now.toISOString())];
        const later = new Date('2026-12-07T00:00:00Z');
        expect(effectiveAtFor(after, later, { ...DEFAULT_POLICY, etfTargets: equalTargets(['QQQI', 'VOO']) }).toISOString()).toBe('2026-12-14T00:00:00.000Z');
    });

    it('replacing the placeholder and changing the order type in one save: the whole version cools off (B54)', () => {
        const versions = [v(1, legacy, '2026-11-01T00:00:00Z')];
        const mixed: PolicySettings[] = [
            { ...DEFAULT_POLICY, orderType: 'ladder' },
            { ...DEFAULT_POLICY, shares: 'frac' },
            { ...DEFAULT_POLICY, coolingDays: 0 },
            { ...DEFAULT_POLICY, singleStockLimit: 0.1 },
        ];
        for (const next of mixed) {
            expect(leavesPlaceholder(versions, now, next)).toBe(false);
            expect(effectiveAtFor(versions, now, next).toISOString()).toBe('2026-12-13T12:00:00.000Z');
        }
        // basket only, with the symbol moving with it: at once
        const basket: PolicySettings = { ...legacy, symbol: 'VOO', etfTargets: equalTargets(['QQQI', 'VOO']) };
        expect(effectiveAtFor(versions, now, basket)).toEqual(now);
    });

    it('Profile says to change the basket alone first when other rules change too (B54)', () => {
        const src = readFileSync('components/profile/PolicyCard.tsx', 'utf8');
        expect(src).toMatch(/replacing \? t\('legacyMixed'\)/);
        for (const l of ['zh', 'en']) expect(JSON.parse(readFileSync(`messages/${l}.json`, 'utf8')).PolicyCard.legacyMixed).toContain('QQQI 100%');
    });

    it('records legacyPlaceholder on the rule_change event', () => {
        const src = readFileSync('lib/actions/policy.actions.ts', 'utf8');
        expect(src).toMatch(/legacyPlaceholder \? \{ legacyPlaceholder: true \}/);
        expect(src).toMatch(/effectiveAtFor\(versions, now, checked\.settings\)/);
    });

    it('no longer says the order card uses settings in this browser (B39)', () => {
        for (const l of ['zh', 'en', 'pl', 'ar']) {
            const m = JSON.parse(readFileSync(`messages/${l}.json`, 'utf8'));
            expect(m.PolicyCard.none).toContain('{summary}');
            expect(m.PolicyCard.none).not.toMatch(/浏览器|browser|przeglądar|المتصفح/i);
        }
    });
});
