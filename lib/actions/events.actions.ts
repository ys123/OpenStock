'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { userPrefModel } from '@/database/models/user-pref.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { confirmCandidate, rejectCandidate } from '@/lib/events/candidates';
import { validSecEmail } from '@/lib/events/sec';
import { mongoEventStore } from '@/lib/events/store';
import type { EventCandidate } from '@/lib/events/types';

// "Pending events" on /ledger (T12/R6): proposals waiting for the user. Confirming writes the events calendar;
// rejecting keeps the row so the same event is never proposed again.
export async function getPendingEvents(): Promise<EventCandidate[]> {
    try {
        const userId = await requireUserIdForRead();
        return await mongoEventStore.list(userId, 'proposed');
    } catch {
        return [];
    }
}

export async function decideEvent(id: string, decision: 'confirm' | 'reject'): Promise<{ ok: boolean }> {
    const userId = await requireUserId();
    const key = String(id ?? '');
    const ok = decision === 'confirm'
        ? await confirmCandidate(mongoEventStore, userId, key)
        : decision === 'reject' ? await rejectCandidate(mongoEventStore, userId, key) : false;
    revalidatePath('/ledger');
    return { ok };
}

export async function getSecContactEmail(): Promise<string> {
    try {
        const userId = await requireUserIdForRead();
        const db = await connectToDatabase();
        const pref = await userPrefModel(db).findOne({ userId }, { secContactEmail: 1 }).lean();
        return pref?.secContactEmail ?? '';
    } catch {
        return '';
    }
}

/** An empty value clears it (and stops SEC requests for this user). */
export async function setSecContactEmail(email: string): Promise<{ ok: boolean; error?: 'invalid' }> {
    const userId = await requireUserId();
    const raw = String(email ?? '').trim();
    const value = raw ? validSecEmail(raw) : '';
    if (value === null) return { ok: false, error: 'invalid' };
    const db = await connectToDatabase();
    await userPrefModel(db).updateOne({ userId }, value ? { $set: { secContactEmail: value } } : { $unset: { secContactEmail: 1 } }, { upsert: true });
    revalidatePath('/profile');
    return { ok: true };
}
