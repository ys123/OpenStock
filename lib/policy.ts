// Investment policy versions (T11). The weekly plan's settings are saved as numbered versions, each with a reason. A
// change takes effect only after a cooling-off period, and the old rules keep applying until then. The period is
// the one in force when the change is made, so shortening it waits out the old period too. Default 7 days; 0 allowed.

import { ETF_BASKET } from '@/lib/etf/basket';

export const DEFAULT_COOLING_DAYS = 7;
export const MAX_COOLING_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export type PolicySettings = {
    symbol: string;                   // the ETF the order card opens on
    orderType: 'single' | 'ladder';
    shares: 'whole' | 'frac';
    coolingDays: number;
};

export type PolicyVersion = {
    version: number;
    settings: PolicySettings;
    reason: string;
    createdAt: string;   // ISO
    effectiveAt: string; // ISO
};

export const DEFAULT_POLICY: PolicySettings = { symbol: 'QQQI', orderType: 'single', shares: 'whole', coolingDays: DEFAULT_COOLING_DAYS };

export type PolicyError = 'reason' | 'symbol' | 'orderType' | 'shares' | 'coolingDays' | 'unchanged';

export function validatePolicy(input: Partial<PolicySettings>, reason: string): { ok: true; settings: PolicySettings; reason: string } | { ok: false; error: PolicyError } {
    const why = String(reason ?? '').trim();
    if (why.length < 3 || why.length > 1000) return { ok: false, error: 'reason' };
    const symbol = String(input.symbol ?? '').trim().toUpperCase();
    if (!(ETF_BASKET as readonly string[]).includes(symbol)) return { ok: false, error: 'symbol' };
    if (input.orderType !== 'single' && input.orderType !== 'ladder') return { ok: false, error: 'orderType' };
    if (input.shares !== 'whole' && input.shares !== 'frac') return { ok: false, error: 'shares' };
    const days = Number(input.coolingDays);
    if (!Number.isInteger(days) || days < 0 || days > MAX_COOLING_DAYS) return { ok: false, error: 'coolingDays' };
    return { ok: true, settings: { symbol, orderType: input.orderType, shares: input.shares, coolingDays: days }, reason: why };
}

export const samePolicy = (a: PolicySettings, b: PolicySettings) =>
    a.symbol === b.symbol && a.orderType === b.orderType && a.shares === b.shares && a.coolingDays === b.coolingDays;

/**
 * The version in force at `now` and the changes still cooling off. The newest version (highest number) whose
 * effectiveAt has passed is in force. A change made later can come due earlier than one made before it (the cooling
 * period of the version in force may have shortened in between); the later decision wins, and an older change still
 * cooling off is then superseded: it never takes effect and is not listed as pending.
 */
export function policyAt(versions: PolicyVersion[], now: Date): { current: PolicyVersion | null; pending: PolicyVersion[] } {
    const sorted = [...versions].sort((a, b) => a.version - b.version);
    const t = now.getTime();
    let current: PolicyVersion | null = null;
    for (const v of sorted) if (Date.parse(v.effectiveAt) <= t) current = v;
    const pending = sorted.filter((v) => Date.parse(v.effectiveAt) > t && (!current || v.version > current.version));
    return { current, pending };
}

/** When a change made at `now` takes effect: after the cooling-off period of the policy in force. The very first
 *  version takes effect at once, since there are no old rules to keep. */
export function effectiveAtFor(versions: PolicyVersion[], now: Date): Date {
    if (!versions.length) return now;
    const { current } = policyAt(versions, now);
    const days = current?.settings.coolingDays ?? DEFAULT_COOLING_DAYS;
    return new Date(now.getTime() + days * DAY_MS);
}
