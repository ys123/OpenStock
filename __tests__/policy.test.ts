import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, effectiveAtFor, policyAt, validatePolicy, type PolicyVersion } from '@/lib/policy';

const v = (version: number, createdAt: string, effectiveAt: string, patch: Partial<typeof DEFAULT_POLICY> = {}): PolicyVersion => ({
    version, settings: { ...DEFAULT_POLICY, ...patch }, reason: 'because', createdAt, effectiveAt,
});

describe('policy versions', () => {
    it('needs a reason and valid settings', () => {
        expect(validatePolicy(DEFAULT_POLICY, '')).toEqual({ ok: false, error: 'reason' });
        expect(validatePolicy({ ...DEFAULT_POLICY, symbol: 'NVDA' }, 'try a stock')).toEqual({ ok: false, error: 'symbol' });
        expect(validatePolicy({ ...DEFAULT_POLICY, coolingDays: -1 }, 'no wait')).toEqual({ ok: false, error: 'coolingDays' });
        expect(validatePolicy({ ...DEFAULT_POLICY, symbol: 'jepq', coolingDays: 0 }, '  diversify  ')).toEqual({
            ok: true, settings: { ...DEFAULT_POLICY, symbol: 'JEPQ', coolingDays: 0 }, reason: 'diversify',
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
