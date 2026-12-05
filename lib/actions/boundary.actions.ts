'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { orderSettingsModel } from '@/database/models/order-settings.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { BOUNDARY_CHOICES, boundaryLocked, boundaryOf, type BoundaryChoice, type BoundaryChoices } from '@/lib/boundary';
import { readBoundaryChoices } from '@/lib/boundary-store';
import { sanitizeOrderSettings } from '@/lib/order-settings';
import { readPlanSchedule } from '@/lib/plan-schedule';
import { isRateLimited } from '@/lib/rate-limit';

// R17: the boundary-week choice. It reads the calendar only: no price, return or indicator goes into it.

export async function getBoundaryChoices(): Promise<BoundaryChoices> {
    try {
        return await readBoundaryChoices(await requireUserIdForRead());
    } catch {
        return {};
    }
}

export type BoundaryChoiceResult = { ok: true } | { ok: false; error: 'invalid' | 'notBoundary' | 'locked' | 'rateLimited' };

/** Saves "split" or "merge" for the boundary week whose last buy is `last`, until that day's New York open. */
export async function setBoundaryChoice(last: string, choice: BoundaryChoice): Promise<BoundaryChoiceResult> {
    const userId = await requireUserId();
    const date = String(last);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !BOUNDARY_CHOICES.includes(choice)) return { ok: false, error: 'invalid' };
    const { funding, closed } = await readPlanSchedule(userId);
    const b = boundaryOf(date, closed, funding);
    if (!b || b.last !== date) return { ok: false, error: 'notBoundary' };
    const now = new Date();
    if (boundaryLocked(date, now)) return { ok: false, error: 'locked' };
    // The same choice again changes nothing and is not a new event (the review counts choices, not clicks)
    if ((await readBoundaryChoices(userId))[date] === choice) return { ok: true };
    if (await isRateLimited(`boundary:${userId}`, 20, 600)) return { ok: false, error: 'rateLimited' };
    const db = await connectToDatabase();
    await orderSettingsModel(db).updateOne(
        { userId },
        { $set: { [`boundary.${date}`]: { choice, at: now } }, $setOnInsert: { settings: sanitizeOrderSettings(null) } },
        { upsert: true },
    );
    await behaviorEventModel(db).create({ userId, type: 'boundary_choice', at: now, date, data: { last: b.last, d1: b.d1, choice, at: now.toISOString() } });
    for (const p of ['/plan', '/dashboard', '/performance']) revalidatePath(p);
    return { ok: true };
}
