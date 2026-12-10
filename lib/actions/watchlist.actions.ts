'use server';

import { connectToDatabase } from '@/database/mongoose';
import { watchlistModel } from '@/database/models/watchlist.model';
import { revalidatePath } from 'next/cache';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { getTranslations } from 'next-intl/server';
import { normalizeNote } from '@/lib/watchlist-note';

// Tickers as Finnhub writes them (AAPL, BRK.B, RELIANCE.NS, M&M.NS, 0700.HK, BINANCE:BTCUSDT). Server actions take
// untrusted input, and every symbol here becomes Finnhub calls on /watchlist.
const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9.&:-]{0,24}$/;
const MAX_WATCHLIST = 50;

// -- CRUD Operations --

export async function addToWatchlist(symbol: string, company: string) {
    const userId = await requireUserId();
    const ticker = String(symbol ?? '').trim().toUpperCase();
    if (!SYMBOL_PATTERN.test(ticker)) throw new Error('Invalid symbol');
    const name = String(company ?? '').trim().slice(0, 120);
    try {
        const Watchlist = watchlistModel(await connectToDatabase());

        if (!(await Watchlist.exists({ userId, symbol: ticker })) && (await Watchlist.countDocuments({ userId })) >= MAX_WATCHLIST) {
            const t = await getTranslations('Errors');
            return { error: t('watchlistFull', { max: MAX_WATCHLIST }) };
        }

        // Upsert to avoid duplicates/errors if it already exists
        const newItem = await Watchlist.findOneAndUpdate(
            { userId, symbol: ticker },
            {
                userId,
                symbol: ticker,
                company: name,
                addedAt: new Date()
            },
            { upsert: true, returnDocument: 'after' }
        );

        revalidatePath('/', 'layout'); // sidebar lists the watchlist on every page
        return JSON.parse(JSON.stringify(newItem));
    } catch (error) {
        console.error('Error adding to watchlist:', error);
        throw new Error('Failed to add to watchlist');
    }
}

export async function removeFromWatchlist(symbol: string) {
    const userId = await requireUserId();
    try {
        await watchlistModel(await connectToDatabase()).findOneAndDelete({ userId, symbol: symbol.toUpperCase() });
        revalidatePath('/', 'layout'); // sidebar lists the watchlist on every page
        return { success: true };
    } catch (error) {
        console.error('Error removing from watchlist:', error);
        throw new Error('Failed to remove from watchlist');
    }
}

/** R21: saves the "why I want to buy it" line of one starred symbol. Empty clears it. Only the user's own row. */
export async function setWatchlistNote(symbol: string, note: string): Promise<{ ok: true; note: string } | { ok: false; error: 'invalid' | 'notFound' }> {
    const userId = await requireUserId();
    const ticker = String(symbol ?? '').trim().toUpperCase();
    const text = normalizeNote(note);
    if (!SYMBOL_PATTERN.test(ticker) || text === null) return { ok: false, error: 'invalid' };
    const update = text ? { $set: { note: text } } : { $unset: { note: 1 as const } };
    const res = await watchlistModel(await connectToDatabase()).updateOne({ userId, symbol: ticker }, update);
    if (!res.matchedCount) return { ok: false, error: 'notFound' };
    revalidatePath('/watchlist');
    return { ok: true, note: text };
}

export async function getUserWatchlist() {
    const userId = await requireUserIdForRead();
    try {
        const watchlist = await watchlistModel(await connectToDatabase()).find({ userId }).sort({ addedAt: -1 });
        return JSON.parse(JSON.stringify(watchlist));
    } catch (error) {
        console.error('Error fetching watchlist:', error);
        return [];
    }
}

// Check if a symbol is in the user's watchlist
export async function isStockInWatchlist(symbol: string) {
    const userId = await requireUserIdForRead();
    try {
        const item = await watchlistModel(await connectToDatabase()).findOne({ userId, symbol: symbol.toUpperCase() });
        return !!item;
    } catch (error) {
        console.error('Error checking watchlist status:', error);
        return false;
    }
}
