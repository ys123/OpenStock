import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, allocationVsTargets, effectiveAtFor, policyAt, policyDiff, settingsInForce, validatePolicy, withDefaults, type PolicyVersion } from '@/lib/policy';
import { exposureOf } from '@/lib/exposure';

const v = (version: number, createdAt: string, effectiveAt: string, patch: Partial<typeof DEFAULT_POLICY> = {}): PolicyVersion => ({
    version, settings: { ...DEFAULT_POLICY, ...patch }, reason: 'because', createdAt, effectiveAt,
});

describe('policy versions', () => {
    it('needs a reason and valid settings', () => {
        expect(validatePolicy(DEFAULT_POLICY, '')).toEqual({ ok: false, error: 'reason' });
        expect(validatePolicy({ ...DEFAULT_POLICY, symbol: 'NVDA' }, 'try a stock')).toEqual({ ok: false, error: 'symbol' });
        expect(validatePolicy({ ...DEFAULT_POLICY, coolingDays: -1 }, 'no wait')).toEqual({ ok: false, error: 'coolingDays' });
        const two = [{ symbol: 'QQQI', weight: 5000 }, { symbol: 'VOO', weight: 5000 }];
        expect(validatePolicy({ ...DEFAULT_POLICY, etfTargets: two, symbol: 'voo', coolingDays: 0 }, '  diversify  ')).toEqual({
            ok: true, settings: { ...DEFAULT_POLICY, etfTargets: two, symbol: 'VOO', coolingDays: 0 }, reason: 'diversify',
        });
    });

    it('applies the first version at once and later ones after the cooling-off period', () => {
        const now = new Date('2026-12-05T12:00:00Z');
        expect(effectiveAtFor([], now)).toEqual(now);
        const first = v(1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
        expect(effectiveAtFor([first], now).toISOString()).toBe('2026-12-12T12:00:00.000Z');
    });

    it('keeps the old rules until a change takes effect', () => {
        const versions = [
            v(1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
            v(2, '2026-12-05T00:00:00Z', '2026-12-12T00:00:00Z', { orderType: 'ladder' }),
        ];
        const before = policyAt(versions, new Date('2026-12-10T00:00:00Z'));
        expect(before.current?.version).toBe(1);
        expect(before.pending.map((p) => p.version)).toEqual([2]);
        const after = policyAt(versions, new Date('2026-12-12T00:00:01Z'));
        expect(after.current?.settings.orderType).toBe('ladder');
        expect(after.pending).toEqual([]);
    });

    it('makes shortening the period wait out the old one; at 0 the next change is immediate', () => {
        const versions = [
            v(1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
            v(2, '2026-12-02T00:00:00Z', '2026-12-09T00:00:00Z', { coolingDays: 0 }),
        ];
        expect(effectiveAtFor(versions, new Date('2026-12-05T00:00:00Z')).toISOString()).toBe('2026-12-12T00:00:00.000Z');
        const later = new Date('2026-12-10T00:00:00Z');
        expect(effectiveAtFor(versions, later)).toEqual(later);
    });

    it('lets a later change win over an older one still cooling off', () => {
        // v1 waits 30 days; v2 (made day 0) shortens it to 0 and comes due Jan 1; v3 (made day 1) comes due Jan 2.
        // Once v2 is in force, v4 is immediate (Jan 1 12:00) and must not be overridden by v3 on Jan 2.
        const versions = [
            v(1, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', { coolingDays: 30 }),
            v(2, '2026-12-02T00:00:00Z', '2027-01-01T00:00:00Z', { coolingDays: 0 }),
            v(3, '2026-12-03T00:00:00Z', '2027-01-02T00:00:00Z', { coolingDays: 0, orderType: 'ladder' }),
            v(4, '2027-01-01T12:00:00Z', '2027-01-01T12:00:00Z', { coolingDays: 0, shares: 'frac' }),
        ];
        const later = policyAt(versions, new Date('2027-01-03T00:00:00Z'));
        expect(later.current?.version).toBe(4);
        expect(later.pending).toEqual([]);
        const between = policyAt(versions, new Date('2027-01-01T13:00:00Z'));
        expect(between.current?.version).toBe(4);
        expect(between.pending).toEqual([]); // v3 is superseded, not waiting
    });
});

describe('policy settings that change orders (R1)', () => {
    it('reads versions saved before R1 with defaults, without rewriting them (B2)', () => {
        const old = withDefaults({ symbol: 'QQQI', orderType: 'single', shares: 'whole', coolingDays: 7 });
        expect(old.singleStockLimit).toBe(0.15);
        expect(old.etfTargets).toEqual([{ symbol: 'QQQI', weight: 10_000 }]);
        expect(old.etfTargets.reduce((s, x) => s + x.weight, 0)).toBe(10_000);
    });

    it('refuses targets that do not add up to 10000, repeat an ETF or are not symbols (B2)', () => {
        const bad = (etfTargets: { symbol: string; weight: number }[]) => validatePolicy({ ...DEFAULT_POLICY, etfTargets }, 'rebalance');
        expect(bad([{ symbol: 'QQQI', weight: 5000 }, { symbol: 'JEPQ', weight: 4000 }])).toEqual({ ok: false, error: 'etfTargets' });
        expect(bad([{ symbol: 'QQQI', weight: 5000 }, { symbol: 'QQQI', weight: 5000 }])).toEqual({ ok: false, error: 'etfTargets' });
        expect(bad([{ symbol: 'QQQI', weight: 5000 }, { symbol: 'not a symbol', weight: 5000 }])).toEqual({ ok: false, error: 'etfTargets' });
        expect(bad([{ symbol: 'QQQI', weight: 5000.5 }, { symbol: 'JEPQ', weight: 4999.5 }])).toEqual({ ok: false, error: 'etfTargets' });
        expect(bad([{ symbol: 'QQQI', weight: 6000 }, { symbol: 'JEPQ', weight: 4000 }])).toMatchObject({ ok: true });
        expect(validatePolicy({ ...DEFAULT_POLICY, singleStockLimit: 0.6 }, 'bigger')).toEqual({ ok: false, error: 'singleStockLimit' });
    });

    it('keeps the old limit and targets during the cooling-off period, then switches (B1)', () => {
        const versions = [
            v(1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
            v(2, '2026-12-05T00:00:00Z', '2026-12-12T00:00:00Z', { singleStockLimit: 0.25, etfTargets: [{ symbol: 'QQQI', weight: 7000 }, { symbol: 'JEPQ', weight: 3000 }] }),
        ];
        const ibkr = { positions: { NVDA: 200_000 }, cashCents: 800_000 }; // 20% of IBKR
        const at = (iso: string) => settingsInForce(policyAt(versions, new Date(iso)).current);

        const before = at('2026-12-10T00:00:00Z');
        expect(before.singleStockLimit).toBe(0.15);
        expect(exposureOf('NVDA', ibkr, { positions: {}, cashCents: 0 }, {}, before.singleStockLimit).overLimit).toBe(true);
        expect(before.etfTargets).toEqual([{ symbol: 'QQQI', weight: 10_000 }]);

        const after = at('2026-12-12T00:00:01Z');
        expect(after.singleStockLimit).toBe(0.25);
        expect(exposureOf('NVDA', ibkr, { positions: {}, cashCents: 0 }, {}, after.singleStockLimit).overLimit).toBe(false);
        const top = allocationVsTargets(after.etfTargets, { QQQI: 50, JEPQ: 50 })[0];
        expect(top.symbol).toBe('QQQI');
        expect(top.gap).toBeCloseTo(0.2);
    });

    it('lists what changed between versions', () => {
        const a = DEFAULT_POLICY;
        const b = { ...a, singleStockLimit: 0.2, etfTargets: [{ symbol: 'QQQI', weight: 6000 }, { symbol: 'JEPQ', weight: 4000 }] };
        expect(policyDiff(a, a)).toEqual([]);
        const diff = policyDiff(a, b);
        expect(diff[0]).toEqual({ field: 'singleStockLimit', from: 0.15, to: 0.2 });
        expect(diff[1]).toMatchObject({ field: 'etfTargets' });
        expect((diff[1] as { changes: unknown[] }).changes).toContainEqual({ symbol: 'QQQI', from: 10_000, to: 6000 });
        expect((diff[1] as { changes: unknown[] }).changes).toContainEqual({ symbol: 'JEPQ', from: 0, to: 4000 });
    });
});
