'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { policyVersionModel } from '@/database/models/policy-version.model';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { effectiveAtFor, policyAt, samePolicy, validatePolicy, type PolicyError, type PolicySettings, type PolicyVersion } from '@/lib/policy';

export type PolicyState = { versions: PolicyVersion[]; current: PolicyVersion | null; pending: PolicyVersion[] };

async function load(userId: string): Promise<PolicyVersion[]> {
    const db = await connectToDatabase();
    const rows = await policyVersionModel(db).find({ userId }).sort({ version: 1 }).lean();
    return rows.map((r) => ({
        version: r.version,
        settings: { symbol: r.settings.symbol, orderType: r.settings.orderType, shares: r.settings.shares, coolingDays: r.settings.coolingDays },
        reason: r.reason,
        createdAt: new Date(r.createdAt).toISOString(),
        effectiveAt: new Date(r.effectiveAt).toISOString(),
    }));
}

export async function getPolicyState(): Promise<PolicyState> {
    try {
        const versions = await load(await requireUserIdForRead());
        return { versions, ...policyAt(versions, new Date()) };
    } catch {
        return { versions: [], current: null, pending: [] };
    }
}

// Saves a new version. It takes effect after the cooling-off period of the policy in force (at once for the first).
export async function proposePolicy(settings: PolicySettings, reason: string): Promise<{ ok: true; version: PolicyVersion } | { ok: false; error: PolicyError }> {
    const userId = await requireUserId();
    const checked = validatePolicy(settings, reason);
    if (!checked.ok) return checked;
    const versions = await load(userId);
    const latest = versions.at(-1);
    if (latest && samePolicy(latest.settings, checked.settings)) return { ok: false, error: 'unchanged' };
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
