'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { policyVersionModel } from '@/database/models/policy-version.model';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { checkBasketSymbol, effectiveAtFor, newBasketSymbols, policyAt, samePolicy, validatePolicy, type EtfCheck, type PolicyError, type PolicySettings, type PolicyVersion } from '@/lib/policy';
import { readPolicyVersions } from '@/lib/policy-store';
import { isUsEtp } from '@/lib/actions/finnhub.actions';
import { daysAgo, getDailyBars } from '@/lib/market/daily-bars';

export type PolicyState = { versions: PolicyVersion[]; current: PolicyVersion | null; pending: PolicyVersion[] };

const load = readPolicyVersions;

export async function getPolicyState(): Promise<PolicyState> {
    try {
        const versions = await load(await requireUserIdForRead());
        return { versions, ...policyAt(versions, new Date()) };
    } catch {
        return { versions: [], current: null, pending: [] };
    }
}

// A symbol may join the basket only if Finnhub's US list types it as an exchange-traded product and Tiingo has daily
// bars for it (the order card needs the last close).
const etfDeps = {
    isEtp: (s: string) => isUsEtp(s).catch(() => false),
    hasBars: async (s: string) => !!(await getDailyBars(s, daysAgo(30)).catch(() => null))?.length,
};
const checkEtf = (symbol: string) => checkBasketSymbol(symbol, etfDeps);

/** For Profile's "add ETF" field, before the change is saved. proposePolicy checks again. */
export async function checkPolicyEtf(symbol: string): Promise<EtfCheck> {
    await requireUserId();
    return checkEtf(symbol);
}

// Saves a new version. It takes effect after the cooling-off period of the policy in force (at once for the first).
export async function proposePolicy(settings: PolicySettings, reason: string): Promise<{ ok: true; version: PolicyVersion } | { ok: false; error: PolicyError } | { ok: false; error: 'notEtf' | 'noBars'; symbol: string }> {
    const userId = await requireUserId();
    const checked = validatePolicy(settings, reason);
    if (!checked.ok) return checked;
    const versions = await load(userId);
    const latest = versions.at(-1);
    if (latest && samePolicy(latest.settings, checked.settings)) return { ok: false, error: 'unchanged' };
    // Only ETFs new to the basket are checked: one already in a saved version stays allowed
    for (const symbol of newBasketSymbols(versions, checked.settings)) {
        const etf = await checkEtf(symbol);
        if (!etf.ok) return etf;
    }
    const now = new Date();
    const doc = {
        userId,
        version: (latest?.version ?? 0) + 1,
        settings: checked.settings,
        reason: checked.reason,
        createdAt: now,
        effectiveAt: effectiveAtFor(versions, now),
    };
    const db = await connectToDatabase();
    await policyVersionModel(db).create(doc);
    await behaviorEventModel(db).create({
        userId, type: 'rule_change', at: now,
        data: { setting: 'policy', version: doc.version, effectiveAt: doc.effectiveAt.toISOString() },
    }).catch(() => {});
    for (const p of ['/profile', '/plan', '/dashboard', '/performance']) revalidatePath(p);
    return { ok: true, version: { version: doc.version, settings: doc.settings, reason: doc.reason, createdAt: now.toISOString(), effectiveAt: doc.effectiveAt.toISOString() } };
}
