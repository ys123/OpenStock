'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { userPrefModel } from '@/database/models/user-pref.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { addDays, cycleOfDate, nowInNewYork } from '@/lib/nyse-calendar';
import { readPlanSchedule } from '@/lib/plan-schedule';
import { readOrderSettings } from '@/lib/order-settings-store';
import { readBoundaryChoices } from '@/lib/boundary-store';
import { orderCycle } from '@/lib/boundary';
import { readPolicyVersions } from '@/lib/policy-store';
import { basketOf } from '@/lib/policy';
import { getLedger } from '@/lib/actions/ledger.actions';
import { getLedgerPrices } from '@/lib/ledger/prices';
import { valueLedger } from '@/lib/ledger/value';
import { REMINDER_KINDS, stockShare, type ReminderKind, type StockShare } from '@/lib/reminders';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A reminder's date is the buy it is about, or today: never far from today. */
const LOG_WINDOW_DAYS = 45;

/**
 * Log a reminder the page has just shown (R39, B131), once per kind and date, as a `reminder` behavior event: the yearly
 * review counts them (R37). `date` is what the reminder is about (the buy date, or today); the event's own date is
 * today in New York, so a reminder about a December buy shown in January counts in January.
 */
export async function logReminder(kind: ReminderKind, date: string): Promise<{ ok: boolean }> {
    const userId = await requireUserId();
    if (!(REMINDER_KINDS as readonly string[]).includes(kind) || !DATE.test(String(date))) return { ok: false };
    const today = nowInNewYork().date;
    if (date < addDays(today, -LOG_WINDOW_DAYS) || date > addDays(today, LOG_WINDOW_DAYS)) return { ok: false };
    const db = await connectToDatabase();
    await behaviorEventModel(db).updateOne(
        { userId, type: 'reminder', ref: `${kind}:${date}` },
        { $setOnInsert: { at: new Date(), date: today, data: { kind, for: date } } },
        { upsert: true },
    );
    return { ok: true };
}

/**
 * "I've placed it again" on the not-filled reminder (R39): the reminder stays away for the rest of today. Stored like the
 * R12 mark, one per buy date and day, so the original buy's own mark is left as it was.
 */
export async function markReorderPlaced(buyDate: string): Promise<{ ok: boolean }> {
    const userId = await requireUserId();
    const date = String(buyDate);
    if (!DATE.test(date)) return { ok: false };
    const { funding, closed } = await readPlanSchedule(userId);
    if (!cycleOfDate(date, closed, funding)) return { ok: false };
    const today = nowInNewYork().date;
    const db = await connectToDatabase();
    await behaviorEventModel(db).updateOne(
        { userId, type: 'order_placed', ref: `reorder:${date}:${today}` },
        { $setOnInsert: { at: new Date(), date: today, data: { reorder: date } } },
        { upsert: true },
    );
    return { ok: true };
}

/** Profile → buying settings → reference stock share, a whole percent 1–99; null clears it. A preference: no cooling-off. */
export async function setStockShareTarget(percent: number | null): Promise<{ ok: boolean }> {
    const userId = await requireUserId();
    const value = percent === null ? null : Number(percent);
    if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= 99)) return { ok: false };
    const db = await connectToDatabase();
    await userPrefModel(db).updateOne({ userId }, value === null ? { $unset: { stockShareTarget: 1 } } : { $set: { stockShareTarget: value / 100 } }, { upsert: true });
    revalidatePath('/profile');
    revalidatePath('/plan');
    return { ok: true };
}

export async function getStockShareTarget(): Promise<number | null> {
    try {
        const userId = await requireUserIdForRead();
        const db = await connectToDatabase();
        const row = await userPrefModel(db).findOne({ userId }, { stockShareTarget: 1 }).lean();
        return typeof row?.stockShareTarget === 'number' ? row.stockShareTarget : null;
    } catch {
        return null;
    }
}

export type StockShareView = {
    target: number;
    stockCents: number;
    totalCents: number;
    monthCents: number;      // m: this month's amount, else the latest month that has one
    monthKey: string | null;
    result: StockShare | null;
    missingPrices: string[];
};

/**
 * The /plan line (R39): stock share S/T of both accounts' holdings at the last price (no cash) against the reference.
 * Stocks are what's held that no basket ever named and Schwab never bought (Schwab is ETF-only, R7). Null when no
 * reference share is set.
 */
export async function getStockShare(): Promise<StockShareView | null> {
    try {
        const userId = await requireUserIdForRead();
        const target = await getStockShareTarget();
        if (target === null) return null;
        const [schwab, ibkr, versions, settings, { funding, closed }, choices] = await Promise.all([
            getLedger('schwab'), getLedger('ibkr'), readPolicyVersions(userId), readOrderSettings(userId), readPlanSchedule(userId), readBoundaryChoices(userId),
        ]);
        const etfs = new Set<string>([...versions.flatMap((v) => basketOf(v.settings)), ...schwab.entries.filter((e) => e.kind === 'fill' && e.symbol).map((e) => e.symbol!)]);
        const symbols = [...new Set([...Object.keys(schwab.holdings.positions), ...Object.keys(ibkr.holdings.positions)])];
        const { prices } = await getLedgerPrices(symbols);
        let stockCents = 0;
        let totalCents = 0;
        const missingPrices: string[] = [];
        for (const v of [valueLedger(schwab.entries, prices), valueLedger(ibkr.entries, prices)]) {
            for (const p of v.positions) {
                if (!(p.qty > 0)) continue;
                if (p.marketValueCents === null) { missingPrices.push(p.symbol); continue; }
                totalCents += p.marketValueCents;
                if (!etfs.has(p.symbol)) stockCents += p.marketValueCents;
            }
        }
        const today = nowInNewYork().date;
        const cyc = orderCycle(today, closed, funding, choices);
        const amount = (k: string) => Math.round(Number(settings.month[k] ?? 0) * 100) || 0;
        const monthKey = cyc && amount(cyc.key) > 0 ? cyc.key : Object.keys(settings.month).filter((k) => amount(k) > 0).sort().at(-1) ?? null;
        const monthCents = monthKey ? amount(monthKey) : 0;
        return {
            target, stockCents, totalCents, monthCents, monthKey,
            result: missingPrices.length ? null : stockShare(stockCents, totalCents, target, monthCents),
            missingPrices: [...new Set(missingPrices)],
        };
    } catch {
        return null;
    }
}
