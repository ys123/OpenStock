'use server';

import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import { userPrefModel } from '@/database/models/user-pref.model';
import { behaviorEventModel } from '@/database/models/behavior-event.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { readChartData, readWithholding, type ChartData } from '@/lib/chart/store';
import { DEFAULT_WITHHOLDING, validWithholding } from '@/lib/chart/series';
import { readStockCard } from '@/lib/stock-store';
import { stockOrderLimit } from '@/lib/order-calc';

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

/** R27: one symbol's chart data for the signed-in user; null without daily bars (non-US, or Tiingo has none). */
export async function getChartData(symbol: string): Promise<ChartData | null> {
    const userId = await requireUserIdForRead();
    const s = String(symbol ?? '').trim().toUpperCase();
    if (!SYMBOL.test(s)) return null;
    return readChartData(userId, s).catch((e) => {
        console.warn('[chart] data unavailable', s, e instanceof Error ? e.message : e);
        return null;
    });
}

/** R28: this week's limit for a stock with a plan, in dollars: the stock order card's own number (same inputs, same
 *  function). null when there is no order this week or no fresh close. */
export async function getStockLimit(symbol: string): Promise<number | null> {
    try {
        const userId = await requireUserIdForRead();
        const s = String(symbol ?? '').trim().toUpperCase();
        if (!SYMBOL.test(s)) return null;
        const card = await readStockCard(userId, s);
        if (card.status.kind !== 'order' || !card.reference) return null;
        const L = stockOrderLimit(card.status.amountCents, { closeCents: card.reference.closeCents, markup: card.reference.markup, stale: card.reference.freshness.stale });
        return L === null ? null : L / 100;
    } catch {
        return null;
    }
}

export async function getWithholdingRate(): Promise<number> {
    try {
        return await readWithholding(await requireUserIdForRead());
    } catch {
        return DEFAULT_WITHHOLDING;
    }
}

/** Profile → buying settings → withholding rate (0% to 30% in 5% steps). A fact about the account, not a rule: no
 *  cooling-off. Logged for the review page like the funding day. */
export async function setWithholdingRate(rate: number): Promise<{ ok: true } | { ok: false; error: 'invalid' }> {
    const userId = await requireUserId();
    const value = validWithholding(rate);
    if (value === null) return { ok: false, error: 'invalid' };
    const old = await readWithholding(userId);
    const db = await connectToDatabase();
    await userPrefModel(db).updateOne({ userId }, { $set: { withholdingRate: value } }, { upsert: true });
    if (old !== value) await behaviorEventModel(db).create({ userId, type: 'rule_change', at: new Date(), data: { setting: 'withholding', old, value } });
    revalidatePath('/profile');
    revalidatePath('/stocks/[symbol]', 'page');
    revalidatePath('/market');
    return { ok: true };
}
