'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { policyVersionModel } from '@/database/models/policy-version.model';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { checkBasketSymbol, effectiveAtFor, leavesPlaceholder, newBasketSymbols, policyAt, samePolicy, validatePolicy, type EtfCheck, type PolicyError, type PolicySettings, type PolicyVersion } from '@/lib/policy';
import { readPolicyVersions } from '@/lib/policy-store';
import { isUsEtp } from '@/lib/actions/finnhub.actions';
import { isRateLimited } from '@/lib/rate-limit';
import { daysAgo, getDailyBars } from '@/lib/market/daily-bars';
import { tiingoCredentialsFor } from '@/lib/secrets/api-keys';
import { tiingoLimits } from '@/lib/tiingo-plan';
import { runEtfPreCheck } from '@/lib/etf-check-store';
import type { EtfPreCheck } from '@/lib/etf-check';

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
// A symbol not yet stored costs a Tiingo request from the budget every account shares (40 an hour on Starter), and
// sign-up is open: a per-user limit keeps one account from spending it on lookups. 20 per ten minutes; 200 when the
// key the user's lookups go through is on Power.
const CHECK_WINDOW_S = 600;
const checkLimit = async (userId: string) => {
    try {
        return tiingoLimits((await tiingoCredentialsFor(userId)).plan).etfChecks;
    } catch {
        return tiingoLimits('starter').etfChecks;
    }
};

export async function checkPolicyEtf(symbol: string): Promise<EtfCheck> {
    const userId = await requireUserId();
    const s = String(symbol ?? '').trim().toUpperCase();
    if (await isRateLimited(`policy-etf:${userId}`, await checkLimit(userId), CHECK_WINDOW_S)) return { ok: false, symbol: s, error: 'rateLimited' };
    return checkEtf(s);
}

/** R57: the pre-add check for an ETF (Profile's policy form, /plan's pending version, a non-basket ETF's page).
 *  Facts only; it never blocks anything. Shares the ETF lookup's per-user limit (a symbol not stored costs a request). */
export async function getEtfPreCheck(symbol: string): Promise<EtfPreCheck | null> {
    const userId = await requireUserId();
    const s = String(symbol ?? '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(s)) return null;
    if (await isRateLimited(`policy-etf:${userId}`, await checkLimit(userId), CHECK_WINDOW_S)) return null;
    return runEtfPreCheck(userId, s).catch(() => null);
}

// Saves a new version. It takes effect after the cooling-off period of the policy in force (at once for the first).
export async function proposePolicy(settings: PolicySettings, reason: string): Promise<{ ok: true; version: PolicyVersion } | { ok: false; error: PolicyError } | { ok: false; error: 'notEtf' | 'noBars' | 'rateLimited'; symbol: string }> {
    const userId = await requireUserId();
    const checked = validatePolicy(settings, reason);
    if (!checked.ok) return checked;
    const versions = await load(userId);
    const latest = versions.at(-1);
    if (latest && samePolicy(latest.settings, checked.settings)) return { ok: false, error: 'unchanged' };
    // Only ETFs new to the basket are checked: one already in a saved version stays allowed
    const fresh = newBasketSymbols(versions, checked.settings);
    if (fresh.length && await isRateLimited(`policy-etf:${userId}`, await checkLimit(userId), CHECK_WINDOW_S, fresh.length)) {
        return { ok: false, error: 'rateLimited', symbol: fresh[0] };
    }
    for (const symbol of fresh) {
        const etf = await checkEtf(symbol);
        if (!etf.ok) return etf;
    }
    const now = new Date();
    const legacyPlaceholder = leavesPlaceholder(versions, now, checked.settings);
    // R57: a snapshot of the pre-add check of each new ETF, against the basket in force. It never stops the save.
    const inForce = policyAt(versions, now).current?.settings ?? null;
    const preAddCheck = fresh.length
        ? Object.fromEntries(await Promise.all(fresh.map(async (s) => [s, await runEtfPreCheck(userId, s, inForce).catch(() => null)] as const)))
        : undefined;
    const doc = {
        userId,
        version: (latest?.version ?? 0) + 1,
        settings: checked.settings,
        reason: checked.reason,
        createdAt: now,
        effectiveAt: effectiveAtFor(versions, now, checked.settings),
        ...(preAddCheck ? { preAddCheck } : {}),
    };
    const db = await connectToDatabase();
    try {
        await policyVersionModel(db).create(doc);
    } catch (e) {
        // Two saves at once both took the same next version number: the unique index keeps the first
        if ((e as { code?: number })?.code === 11000) return { ok: false, error: 'unchanged' };
        throw e;
    }
    await behaviorEventModel(db).create({
        userId, type: 'rule_change', at: now,
        data: { setting: 'policy', version: doc.version, effectiveAt: doc.effectiveAt.toISOString(), ...(legacyPlaceholder ? { legacyPlaceholder: true } : {}) },
    }).catch(() => {});
    for (const p of ['/profile', '/plan', '/dashboard', '/performance']) revalidatePath(p);
    return { ok: true, version: { version: doc.version, settings: doc.settings, reason: doc.reason, createdAt: now.toISOString(), effectiveAt: doc.effectiveAt.toISOString() } };
}
