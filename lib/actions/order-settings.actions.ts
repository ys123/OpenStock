'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { cashFlowModel, fillModel } from '@/database/models/ledger.model';
import { orderSettingsModel } from '@/database/models/order-settings.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { readFundingSchedule } from '@/lib/funding';
import { readOrderSettings } from '@/lib/order-settings-store';
import { addDays, currentCycle, cycleOfDate, nowInNewYork } from '@/lib/nyse-calendar';
import { prefillAmount, sanitizeOrderSettings, SYMBOL_RE, weekBuyDate, type OrderSettings, type Prefill } from '@/lib/order-settings';

/** The stored settings, or null when this user has none yet (the browser then migrates its old copy). */
export async function getOrderSettings(): Promise<OrderSettings | null> {
    try {
        const userId = await requireUserIdForRead();
        const db = await connectToDatabase();
        const row = await orderSettingsModel(db).findOne({ userId }, { settings: 1 }).lean();
        return row ? sanitizeOrderSettings(row.settings) : null;
    } catch {
        return null;
    }
}

export async function saveOrderSettings(raw: unknown): Promise<{ ok: boolean }> {
    const userId = await requireUserId();
    const settings = sanitizeOrderSettings(raw);
    const db = await connectToDatabase();
    await orderSettingsModel(db).updateOne({ userId }, { $set: { settings } }, { upsert: true });
    return { ok: true };
}

export type OrderGuide = {
    cycleKey: string | null;
    prefill: Prefill;
    buyDate: string | null;   // this week's buy
    placed: boolean;          // step 2: the user said the order is placed
    filled: boolean;          // step 3: a fill of the card's symbol in the ledger that week
};

/** The three steps on /plan (R12) and the amount suggestion for a cycle with none yet. */
export async function getOrderGuide(symbol: string): Promise<OrderGuide> {
    const empty: OrderGuide = { cycleKey: null, prefill: null, buyDate: null, placed: false, filled: false };
    try {
        const userId = await requireUserIdForRead();
        const sym = SYMBOL_RE.test(String(symbol)) ? String(symbol) : 'QQQI';
        const db = await connectToDatabase();
        const [settings, funding] = await Promise.all([readOrderSettings(userId), readFundingSchedule(userId)]);
        const closed = new Set(settings.closed);
        const today = nowInNewYork().date;
        const cyc = currentCycle(today, closed, funding);
        const buyDate = weekBuyDate(today, closed, funding);
        let prefill: Prefill = null;
        if (cyc) {
            const deposits = await cashFlowModel(db).find({ userId, account: 'schwab', type: 'deposit', effectiveDate: { $gte: `${cyc.key}-01` } }, { effectiveDate: 1, amountCents: 1 }).lean();
            const next = currentCycle(addDays(cyc.dates.at(-1)!, 1), closed, funding);
            prefill = prefillAmount(cyc, settings.month, deposits.map((d) => ({ date: d.effectiveDate, amountCents: d.amountCents })), next?.dates[0]);
        }
        let placed = false;
        let filled = false;
        if (buyDate) {
            const weekEnd = addDays(buyDate, 7 - ((new Date(`${buyDate}T00:00:00Z`).getUTCDay() + 6) % 7));
            const [mark, fill] = await Promise.all([
                behaviorEventModel(db).exists({ userId, type: 'order_placed', ref: buyDate }),
                fillModel(db).exists({ userId, account: 'schwab', symbol: sym, qty: { $gt: 0 }, effectiveDate: { $gte: buyDate, $lt: weekEnd } }),
            ]);
            filled = !!fill;
            placed = !!mark || filled;
        }
        return { cycleKey: cyc?.key ?? null, prefill, buyDate, placed, filled };
    } catch {
        return empty;
    }
}

/** Step 2: "I've placed this week's order" (logged once per buy date in behavior_events). */
export async function markOrderPlaced(buyDate: string, symbol: string): Promise<{ ok: boolean }> {
    const userId = await requireUserId();
    const date = String(buyDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false };
    const [funding, settings] = await Promise.all([readFundingSchedule(userId), readOrderSettings(userId)]);
    if (!cycleOfDate(date, new Set(settings.closed), funding)) return { ok: false };
    const db = await connectToDatabase();
    await behaviorEventModel(db).updateOne(
        { userId, type: 'order_placed', ref: date },
        { $setOnInsert: { at: new Date(), date, data: { symbol: SYMBOL_RE.test(String(symbol)) ? String(symbol) : '' } } },
        { upsert: true },
    );
    revalidatePath('/plan');
    return { ok: true };
}
