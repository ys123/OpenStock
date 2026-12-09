import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { userPrefModel } from '@/database/models/user-pref.model';
import { syncOffPlanFills } from '@/lib/behavior-review';
import { readPolicyVersions } from '@/lib/policy-store';
import { basketOf, policyAt, settingsInForce } from '@/lib/policy';
import { MAX_COMPARE } from '@/lib/chart/spec';
import { RECOVERY_BLOCK_DAYS, recoveryTrigger, shouldAskRecovery } from '@/lib/watch';

const DAY_MS = 24 * 3600_000;
export const RECENT_SYMBOLS = 8;

export type MarketState = { hidden: boolean; ask: boolean; recent: string[]; compare: string[] };

/** /market's default comparison: QQQI and QQQ, then the other ETFs of the basket in force, four at most. */
export const defaultCompare = (basket: readonly string[]) => [...new Set(['QQQI', 'QQQ', ...basket])].slice(0, MAX_COMPARE);

/**
 * R30: what /market needs about the user. hidden: focus mode is on and the user chose to hide the watch pages with it.
 * ask: the recovery rule (lib/watch.ts) fired since /market last asked. recent: the last eight stock pages opened.
 */
export async function readMarketState(userId: string, now = Date.now()): Promise<MarketState> {
    const db = await connectToDatabase();
    const Events = behaviorEventModel(db);
    const pref = await userPrefModel(db).findOne({ userId }).lean();
    const hidesMarket = pref?.focusHidesMarket === true;
    if (pref?.focusMode && hidesMarket) return { hidden: true, ask: false, recent: [], compare: [] };

    const since = new Date(now - (RECOVERY_BLOCK_DAYS + 1) * DAY_MS);
    await syncOffPlanFills(userId).catch(() => undefined);
    const [views, sessions, offPlan, versions] = await Promise.all([
        Events.find({ userId, type: 'page_view', path: /^\/stocks\// }, { path: 1 }).sort({ at: -1 }).limit(200).lean(),
        Events.find({ userId, type: 'watch_session', at: { $gte: since } }, { at: 1, data: 1 }).lean(),
        Events.find({ userId, type: 'off_plan_fill', at: { $gte: since } }, { at: 1 }).lean(),
        readPolicyVersions(userId).catch(() => []),
    ]);
    const recent: string[] = [];
    for (const v of views) {
        const s = decodeURIComponent(String(v.path).slice('/stocks/'.length)).toUpperCase();
        if (s && !recent.includes(s)) recent.push(s);
        if (recent.length >= RECENT_SYMBOLS) break;
    }
    const trigger = recoveryTrigger({
        sessions: sessions.map((s) => ({ at: new Date(s.at).getTime(), seconds: Number((s.data as { seconds?: number })?.seconds) || 0 })),
        offPlanFills: offPlan.map((e) => new Date(e.at).getTime()),
        policyChanges: versions.map((v) => Date.parse(v.createdAt)),
        now,
    });
    const askedAt = pref?.watchPromptAt ? new Date(pref.watchPromptAt).getTime() : null;
    const basket = basketOf(settingsInForce(policyAt(versions, new Date(now)).current));
    return { hidden: false, ask: shouldAskRecovery(trigger, askedAt, hidesMarket), recent, compare: defaultCompare(basket) };
}
