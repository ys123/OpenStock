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
});
