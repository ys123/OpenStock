'use server';

import { connectToDatabase } from '@/database/mongoose';
import { alertModel } from '@/database/models/alert.model';
import { revalidatePath } from 'next/cache';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { hasFinnhubQuotes } from '@/lib/markets';
import { alertsEnabled } from '@/lib/market-data';
import { isSmaPeriod, sideOf, sma } from '@/lib/sma';
import { daysAgo, getDailyBars } from '@/lib/market/daily-bars';
import { getQuote } from '@/lib/actions/finnhub.actions';

// A ticker (AAPL, BRK.B) or a Binance pair. Anything else, including markup, is rejected:
// the symbol is shown back in the app.
const SYMBOL_PATTERN = /^(BINANCE:[A-Z0-9]{2,20}|[A-Z0-9][A-Z0-9.-]{0,14})$/;
const CONDITIONS = ['ABOVE', 'BELOW'];
// Nothing checks alerts at the moment (see alertsEnabled); a future checker would re-price each active alert's symbol
const MAX_ACTIVE_ALERTS = 50;

// Create a new alert. Server actions take untrusted input, so only validated fields are stored.
export async function createAlert(params: {
    symbol: string;
    targetPrice?: number;
    condition: 'ABOVE' | 'BELOW';
    // A fixed price (the default), or a cross of the simple moving average of the last smaPeriod daily closes
    target?: 'PRICE' | 'SMA';
    smaPeriod?: number;
}) {
    const userId = await requireUserId();
    if (!alertsEnabled) throw new Error('Price alert checks are turned off');
    const symbol = String(params.symbol ?? '').trim().toUpperCase();
    const targetPrice = Number(params.targetPrice);
    const condition = params.condition;

    if (!SYMBOL_PATTERN.test(symbol)) throw new Error('Invalid symbol');
    if (!CONDITIONS.includes(condition)) throw new Error('Invalid condition');
    // A checker would price symbols through Finnhub, whose free plan covers US stocks and crypto
    if (!hasFinnhubQuotes(symbol)) throw new Error('Alerts are available for US stocks and crypto');
    const isSma = params.target === 'SMA';
    if (!isSma && (!Number.isFinite(targetPrice) || targetPrice <= 0)) throw new Error('Target price must be a positive number');
    if (isSma && !isSmaPeriod(params.smaPeriod)) throw new Error('Invalid moving average period');

    const db = await connectToDatabase();
    const Alert = alertModel(db);
    if (await Alert.countDocuments({ userId, active: true }) >= MAX_ACTIVE_ALERTS) {
        throw new Error(`You can have up to ${MAX_ACTIVE_ALERTS} active alerts`);
    }

    // An SMA alert starts from the average and the side the price is on now, so it fires on the next cross
    // rather than at once when the price is already past the line. Codes, not thrown messages: production hides
    // server-action errors, and the modal translates these.
    let smaFields = {};
    if (isSma) {
        // A year of stored Tiingo closes covers SMA 200 (about 250 trading days)
        const [bars, quote] = await Promise.all([getDailyBars(symbol, daysAgo(370)), getQuote(symbol)]);
        if (!bars) return { error: 'historyUnavailable' as const };
        const average = sma(bars.map((b) => b.close), params.smaPeriod!);
        if (average === null) return { error: 'notEnoughHistory' as const };
        // The side comes from the same Finnhub quote the checker compares, so the two can't disagree about which
        // side the price starts on; the last daily close only when Finnhub has none
        const price = quote?.c && quote.c > 0 ? quote.c : bars.at(-1)?.close ?? null;
        smaFields = { target: 'SMA', smaPeriod: params.smaPeriod, targetPrice: average, lastSide: price ? sideOf(price, average) ?? undefined : undefined };
    }

    try {
        // expiresAt and triggered come from the schema defaults, never from the caller
        const newAlert = await Alert.create({ userId, symbol, targetPrice, condition, active: true, ...smaFields });
        revalidatePath('/watchlist');
        return JSON.parse(JSON.stringify(newAlert));
    } catch (error) {
        console.error('Error creating alert:', error);
        throw new Error('Failed to create alert');
    }
}

// Get all alerts for a user
export async function getUserAlerts() {
    const userId = await requireUserIdForRead();
    try {
        const alerts = await alertModel(await connectToDatabase()).find({ userId }).sort({ createdAt: -1 });
        return JSON.parse(JSON.stringify(alerts));
    } catch (error) {
        console.error('Error fetching alerts:', error);
        return [];
    }
}

// Delete an alert
export async function deleteAlert(alertId: string) {
    const userId = await requireUserId();
    // A string id only: an object such as {"$ne": null} would be read as a query operator
    if (typeof alertId !== 'string' || !/^[a-f\d]{24}$/i.test(alertId)) return { success: false };
    try {
        await alertModel(await connectToDatabase()).findOneAndDelete({ _id: alertId, userId });
        revalidatePath('/watchlist');
        return { success: true };
    } catch (error) {
        console.error('Error deleting alert:', error);
        throw new Error('Failed to delete alert');
    }
}
