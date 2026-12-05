// Investment policy versions (T11). The weekly plan's settings are saved as numbered versions, each with a reason. A
// change takes effect only after a cooling-off period, and the old rules keep applying until then. The period is
// the one in force when the change is made, so shortening it waits out the old period too. Default 7 days; 0 allowed.

import { ETF_BASKET } from '@/lib/etf/basket';

export const DEFAULT_COOLING_DAYS = 7;
export const MAX_COOLING_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export type EtfTarget = { symbol: string; weight: number }; // weight in basis points; all of them add up to 10000

export type PolicySettings = {
    symbol: string;                   // the ETF the order card opens on
    orderType: 'single' | 'ladder';
    shares: 'whole' | 'frac';
    coolingDays: number;
    singleStockLimit: number;         // share of the IBKR account one stock may reach (0.15 = 15%)
    etfTargets: EtfTarget[];          // target weights across the ETF basket
};

export type PolicyVersion = {
    version: number;
    settings: PolicySettings;
    reason: string;
    createdAt: string;   // ISO
    effectiveAt: string; // ISO
};

export const DEFAULT_SINGLE_STOCK_LIMIT = 0.15;
export const MIN_SINGLE_STOCK_LIMIT = 0.01;
export const MAX_SINGLE_STOCK_LIMIT = 0.5;
export const FULL_WEIGHT = 10_000;

/** The basket split evenly, in basis points; the remainder goes to the first ETFs so it adds up to 10000. */
export function equalTargets(symbols: readonly string[] = ETF_BASKET): EtfTarget[] {
    const each = Math.floor(FULL_WEIGHT / symbols.length);
    const rest = FULL_WEIGHT - each * symbols.length;
    return symbols.map((symbol, i) => ({ symbol, weight: each + (i < rest ? 1 : 0) }));
}

export const DEFAULT_POLICY: PolicySettings = {
    symbol: 'QQQI', orderType: 'single', shares: 'whole', coolingDays: DEFAULT_COOLING_DAYS,
    singleStockLimit: DEFAULT_SINGLE_STOCK_LIMIT, etfTargets: equalTargets(),
};

/** Fills in fields an older stored version did not have (R1). History is read this way, never rewritten. */
export function withDefaults(stored: Partial<PolicySettings> & Pick<PolicySettings, 'symbol' | 'orderType' | 'shares' | 'coolingDays'>): PolicySettings {
    return {
        symbol: stored.symbol,
        orderType: stored.orderType,
        shares: stored.shares,
        coolingDays: stored.coolingDays,
        singleStockLimit: typeof stored.singleStockLimit === 'number' ? stored.singleStockLimit : DEFAULT_SINGLE_STOCK_LIMIT,
        etfTargets: Array.isArray(stored.etfTargets) && stored.etfTargets.length
            ? stored.etfTargets.map((x) => ({ symbol: x.symbol, weight: x.weight }))
            : equalTargets(),
    };
}

export type PolicyError = 'reason' | 'symbol' | 'orderType' | 'shares' | 'coolingDays' | 'singleStockLimit' | 'etfTargets' | 'unchanged';

function checkTargets(raw: unknown): EtfTarget[] | null {
    if (!Array.isArray(raw) || !raw.length) return null;
    const seen = new Set<string>();
    const out: EtfTarget[] = [];
    for (const x of raw) {
        const symbol = String((x as EtfTarget)?.symbol ?? '').trim().toUpperCase();
        const weight = Number((x as EtfTarget)?.weight);
        if (!(ETF_BASKET as readonly string[]).includes(symbol) || seen.has(symbol)) return null;
        if (!Number.isInteger(weight) || weight < 0 || weight > FULL_WEIGHT) return null;
        seen.add(symbol);
        out.push({ symbol, weight });
    }
    if (out.reduce((s, x) => s + x.weight, 0) !== FULL_WEIGHT) return null;
    return out;
}

export function validatePolicy(input: Partial<PolicySettings>, reason: string): { ok: true; settings: PolicySettings; reason: string } | { ok: false; error: PolicyError } {
    const why = String(reason ?? '').trim();
    if (why.length < 3 || why.length > 1000) return { ok: false, error: 'reason' };
    const symbol = String(input.symbol ?? '').trim().toUpperCase();
    if (!(ETF_BASKET as readonly string[]).includes(symbol)) return { ok: false, error: 'symbol' };
    if (input.orderType !== 'single' && input.orderType !== 'ladder') return { ok: false, error: 'orderType' };
    if (input.shares !== 'whole' && input.shares !== 'frac') return { ok: false, error: 'shares' };
    const days = Number(input.coolingDays);
    if (!Number.isInteger(days) || days < 0 || days > MAX_COOLING_DAYS) return { ok: false, error: 'coolingDays' };
    const limit = Number(input.singleStockLimit);
    if (!Number.isFinite(limit) || limit < MIN_SINGLE_STOCK_LIMIT || limit > MAX_SINGLE_STOCK_LIMIT) return { ok: false, error: 'singleStockLimit' };
    const etfTargets = checkTargets(input.etfTargets);
    if (!etfTargets) return { ok: false, error: 'etfTargets' };
    return {
        ok: true,
        settings: { symbol, orderType: input.orderType, shares: input.shares, coolingDays: days, singleStockLimit: Math.round(limit * 10_000) / 10_000, etfTargets },
        reason: why,
    };
}

const targetsKey = (t: EtfTarget[]) => [...t].sort((a, b) => a.symbol.localeCompare(b.symbol)).map((x) => `${x.symbol}:${x.weight}`).join(',');

export const samePolicy = (a: PolicySettings, b: PolicySettings) => policyDiff(a, b).length === 0;

export type PolicyField = 'symbol' | 'orderType' | 'shares' | 'coolingDays' | 'singleStockLimit' | 'etfTargets';
export type PolicyChange =
    | { field: Exclude<PolicyField, 'etfTargets'>; from: string | number; to: string | number }
    | { field: 'etfTargets'; changes: { symbol: string; from: number; to: number }[] };

/** What changed from one version to the next, field by field (for the review page). */
export function policyDiff(prev: PolicySettings, next: PolicySettings): PolicyChange[] {
    const out: PolicyChange[] = [];
    for (const field of ['symbol', 'orderType', 'shares', 'coolingDays', 'singleStockLimit'] as const) {
        if (prev[field] !== next[field]) out.push({ field, from: prev[field], to: next[field] });
    }
    if (targetsKey(prev.etfTargets) !== targetsKey(next.etfTargets)) {
        const symbols = [...new Set([...prev.etfTargets, ...next.etfTargets].map((x) => x.symbol))];
        const w = (list: EtfTarget[], s: string) => list.find((x) => x.symbol === s)?.weight ?? 0;
        out.push({
            field: 'etfTargets',
            changes: symbols.map((symbol) => ({ symbol, from: w(prev.etfTargets, symbol), to: w(next.etfTargets, symbol) })).filter((c) => c.from !== c.to),
        });
    }
    return out;
}

/** The settings that apply now: the version in force, else the defaults. */
export const settingsInForce = (current: PolicyVersion | null): PolicySettings => current?.settings ?? DEFAULT_POLICY;

export type Allocation = { symbol: string; targetWeight: number; valueCents: number; currentWeight: number | null; gap: number | null };

/**
 * Current weights against the targets, most underweight first. `values`: market value per ETF in cents. gap = target −
 * current (fractions); positive means underweight. With nothing held, every gap is null and the order is the targets'.
 */
export function allocationVsTargets(targets: EtfTarget[], values: Record<string, number>): Allocation[] {
    const total = targets.reduce((s, x) => s + Math.max(0, values[x.symbol] ?? 0), 0);
    const rows = targets.map((x) => {
        const valueCents = Math.max(0, values[x.symbol] ?? 0);
        const currentWeight = total > 0 ? valueCents / total : null;
        const targetWeight = x.weight / FULL_WEIGHT;
        return { symbol: x.symbol, targetWeight, valueCents, currentWeight, gap: currentWeight === null ? null : targetWeight - currentWeight };
    });
    return rows.sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0) || b.targetWeight - a.targetWeight);
}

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
