import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_POLICY, allocationVsTargets, basketAt, basketOf, checkBasketSymbol, defaultSymbol, equalTargets, isLegacyPlaceholder,
    newBasketSymbols, underweightHint, validatePolicy, withDefaults, type PolicySettings, type PolicyVersion,
} from '@/lib/policy';

const version = (n: number, settings: PolicySettings, createdAt: string, effectiveAt: string): PolicyVersion => ({ version: n, settings, reason: 'why', createdAt, effectiveAt });
const withVoo: PolicySettings = { ...DEFAULT_POLICY, etfTargets: [{ symbol: 'QQQI', weight: 7000 }, { symbol: 'VOO', weight: 3000 }] };

describe('ETF basket from the policy (R7)', () => {
    it('defaults to QQQI 100%, also for a user with no versions or an old version without targets (B8)', () => {
        expect(DEFAULT_POLICY).toMatchInlineSnapshot(`
          {
            "coolingDays": 7,
            "etfTargets": [
              {
                "symbol": "QQQI",
                "weight": 10000,
              },
            ],
            "orderType": "single",
            "shares": "whole",
            "singleStockLimit": 0.15,
            "stockPlans": [],
            "symbol": "QQQI",
          }
        `);
        expect(basketOf(withDefaults({ symbol: 'QQQI', orderType: 'single', shares: 'whole', coolingDays: 7 }))).toEqual(['QQQI']);
        expect(basketAt([], new Date())).toEqual(['QQQI']);
    });

    it('with one ETF: that ETF on the card, no underweight line (B8)', () => {
        const rows = allocationVsTargets(DEFAULT_POLICY.etfTargets, { QQQI: 500_00 });
        expect(defaultSymbol(DEFAULT_POLICY, rows)).toBe('QQQI');
        expect(underweightHint(DEFAULT_POLICY, rows)).toBeNull();
    });

    it('accepts a US ETF with daily bars and refuses a stock or a symbol without bars (B9)', async () => {
        const deps = {
            isEtp: async (s: string) => ['VOO', 'NEWETF'].includes(s),
            hasBars: async (s: string) => s === 'VOO',
        };
        expect(await checkBasketSymbol(' voo ', deps)).toEqual({ ok: true, symbol: 'VOO' });
        expect(await checkBasketSymbol('NVDA', deps)).toEqual({ ok: false, symbol: 'NVDA', error: 'notEtf' });
        expect(await checkBasketSymbol('NEWETF', deps)).toEqual({ ok: false, symbol: 'NEWETF', error: 'noBars' });
        expect(await checkBasketSymbol('<x>', deps)).toMatchObject({ ok: false, error: 'notEtf' });
        // Only ETFs no saved version has named are checked again
        const v1 = version(1, DEFAULT_POLICY, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
        expect(newBasketSymbols([v1], withVoo)).toEqual(['VOO']);
        expect(newBasketSymbols([v1, version(2, withVoo, '2026-12-02T00:00:00Z', '2026-12-09T00:00:00Z')], withVoo)).toEqual([]);
    });

    it('counts a new ETF only after the cooling-off period (B9)', () => {
        const versions = [
            version(1, DEFAULT_POLICY, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
            version(2, withVoo, '2026-12-05T00:00:00Z', '2026-12-12T00:00:00Z'),
        ];
        expect(basketAt(versions, new Date('2026-12-11T23:00:00Z'))).toEqual(['QQQI']);
        expect(basketAt(versions, new Date('2026-12-12T00:00:01Z'))).toEqual(['QQQI', 'VOO']);
    });

    it('needs weights adding up to 100% and a default ETF from the basket (B10)', () => {
        expect(validatePolicy({ ...withVoo, etfTargets: [{ symbol: 'QQQI', weight: 7000 }, { symbol: 'VOO', weight: 2000 }] }, 'add VOO')).toEqual({ ok: false, error: 'etfTargets' });
        expect(validatePolicy({ ...withVoo, symbol: 'SPY' }, 'add VOO')).toEqual({ ok: false, error: 'symbol' });
        expect(validatePolicy(withVoo, 'add VOO')).toMatchObject({ ok: true });
    });

    it('opens the card on the most underweight ETF, the policy symbol when nothing is held (B10)', () => {
        const held = allocationVsTargets(withVoo.etfTargets, { QQQI: 900_00, VOO: 100_00 }); // 90/10 against 70/30
        expect(defaultSymbol(withVoo, held)).toBe('VOO');
        expect(underweightHint(withVoo, held)?.symbol).toBe('VOO');
        const none = allocationVsTargets(withVoo.etfTargets, {});
        expect(defaultSymbol(withVoo, none)).toBe('QQQI');
        expect(defaultSymbol({ ...withVoo, symbol: 'VOO' }, none)).toBe('VOO');
        expect(underweightHint(withVoo, none)).toBeNull();
    });

    it('recognises the old five-ETF placeholder without rewriting it', () => {
        const old = equalTargets(['QQQI', 'JEPQ', 'JEPI', 'DIVO', 'SCHD']);
        expect(isLegacyPlaceholder(old)).toBe(true);
        expect(withDefaults({ ...DEFAULT_POLICY, etfTargets: old }).etfTargets).toEqual(old);
        expect(isLegacyPlaceholder(withVoo.etfTargets)).toBe(false);
    });

    it('names no fixed basket in the code (B11)', () => {
        const hits: string[] = [];
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) walk(path);
                else if (/\.(ts|tsx|mjs|js)$/.test(name) && /ETF_BASKET|'JEPQ'|'SCHD'/.test(readFileSync(path, 'utf8'))) hits.push(path);
            }
        };
        for (const dir of ['lib', 'app', 'components']) walk(join(process.cwd(), dir));
        expect(hits).toEqual([]);
    });
});
