'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { userPrefModel } from '@/database/models/user-pref.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { readPlanSchedule } from '@/lib/plan-schedule';
import { currentCycle, fundingDayFor, nowInNewYork, validFundingDay, withFundingChange, type FundingChange } from '@/lib/nyse-calendar';

export type FundingState = {
    schedule: FundingChange[];
    current: number;          // the day the current cycle was laid out with
    next: number;             // the day from the next cycle on
    nextFrom: string | null;  // when `next` differs: the cycle it starts with
};

export async function getFundingState(): Promise<FundingState> {
    let schedule: FundingChange[] = [];
    let closed: ReadonlySet<string> = new Set();
    try {
        const plan = await readPlanSchedule(await requireUserIdForRead());
        schedule = [...plan.funding];
        closed = plan.closed;
    } catch { /* signed out: default */ }
    const today = nowInNewYork().date;
    const cyc = currentCycle(today, closed, schedule);
    const key = cyc?.key ?? today.slice(0, 7);
    const pending = schedule.filter((c) => c.from > key).at(-1) ?? null;
    return { schedule, current: fundingDayFor(key, schedule), next: pending?.day ?? fundingDayFor(key, schedule), nextFrom: pending?.from ?? null };
}

/** Profile → monthly funding day (R9). A fact, not a rule: no cooling-off, but it only applies from the next cycle on
 *  so this cycle's dates and amounts stay as they are. The change is logged in behavior_events for the review page. */
export async function setFundingDay(day: number): Promise<{ ok: boolean; from?: string; error?: 'invalid' }> {
    const userId = await requireUserId();
    const value = validFundingDay(Number(day));
    if (value === null) return { ok: false, error: 'invalid' };
    const { funding: old, closed } = await readPlanSchedule(userId);
    const today = nowInNewYork().date;
    const { schedule, from } = withFundingChange([...old], value, today, closed);
    const before = fundingDayFor(from, old);
    const db = await connectToDatabase();
    await userPrefModel(db).updateOne({ userId }, { $set: { fundingSchedule: schedule } }, { upsert: true });
    if (before !== value) {
        await behaviorEventModel(db).create({ userId, type: 'rule_change', at: new Date(), data: { setting: 'fundingDay', old: before, value, from } });
    }
    for (const p of ['/profile', '/plan', '/dashboard', '/performance']) revalidatePath(p);
    return { ok: true, from };
}

export type FundingChangeLog = { at: string; old: number; value: number; from: string };

/** The funding-day changes for the review page, newest first. */
export async function getFundingChanges(): Promise<FundingChangeLog[]> {
    try {
        const userId = await requireUserIdForRead();
        const db = await connectToDatabase();
        const rows = await behaviorEventModel(db).find({ userId, type: 'rule_change', 'data.setting': 'fundingDay' }, { at: 1, data: 1 }).sort({ at: -1 }).limit(50).lean();
        return rows.map((r) => {
            const d = (r.data ?? {}) as { old?: number; value?: number; from?: string };
            return { at: new Date(r.at).toISOString(), old: Number(d.old), value: Number(d.value), from: String(d.from ?? '') };
        });
    } catch {
        return [];
    }
}
