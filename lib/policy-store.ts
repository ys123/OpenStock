import 'server-only';
import { cache } from 'react';
import { connectToDatabase } from '@/database/mongoose';
import { policyVersionModel } from '@/database/models/policy-version.model';
import { DEFAULT_POLICY, basketOf, withDefaults, type PolicyVersion } from '@/lib/policy';

// Server-only readers of the investment policy (R7). They take a userId, so they never live in a 'use server' file.

// Once per request: the stock page, Overview and /ledger each ask several times (isFund, basketInForce, exposure)
export const readPolicyVersions = cache(async (userId: string): Promise<PolicyVersion[]> => {
    const db = await connectToDatabase();
    const rows = await policyVersionModel(db).find({ userId }).sort({ version: 1 }).lean();
    return rows.map((r) => ({
        version: r.version,
        settings: withDefaults(r.settings),
        reason: r.reason,
        createdAt: new Date(r.createdAt).toISOString(),
        effectiveAt: new Date(r.effectiveAt).toISOString(),
    }));
});

/** Every ETF and planned stock named by a user's policy versions (in force, cooling off or past), plus the default. A symbol about to
 *  come into force is listed too, so its daily bars are stored before the first order needs them. */
export async function readPolicySymbols(userId?: string): Promise<string[]> {
    const out = new Set(basketOf(DEFAULT_POLICY));
    try {
        const db = await connectToDatabase();
        const filter = userId ? { userId } : {};
        // R26: stocks with a plan too, so their daily bars are stored for the order card and the review
        const [etfs, stocks] = await Promise.all([
            policyVersionModel(db).distinct('settings.etfTargets.symbol', filter) as Promise<string[]>,
            policyVersionModel(db).distinct('settings.stockPlans.symbol', filter) as Promise<string[]>,
        ]);
        for (const s of [...etfs, ...stocks]) if (s) out.add(String(s).toUpperCase());
    } catch {
        // database unavailable: the default basket only
    }
    return [...out].sort();
}
