import { Schema, model, models, type Document, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

export interface WatchlistItem extends Document {
    userId: string;
    symbol: string;
    company: string;
    addedAt: Date;
    // R21: "why I want to buy it", one sentence the user writes (for the stock plan later). No score, no signal.
    note?: string;
}

const WatchlistSchema = new Schema<WatchlistItem>(
    {
        userId: { type: String, required: true, index: true },
        symbol: { type: String, required: true, uppercase: true, trim: true },
        company: { type: String, required: true, trim: true },
        addedAt: { type: Date, default: Date.now },
        note: { type: String, trim: true, maxlength: 200 },
    },
    { timestamps: false }
);

// Prevent duplicate symbols per user
WatchlistSchema.index({ userId: 1, symbol: 1 }, { unique: true });

const compiledWatchlist: Model<WatchlistItem> =
    (models?.Watchlist as Model<WatchlistItem>) || model<WatchlistItem>('Watchlist', WatchlistSchema);

export const Watchlist: Model<WatchlistItem> = compiledWatchlist;

export function watchlistModel(db: DbHandle): Model<WatchlistItem> {
    return modelOn(db, 'Watchlist', WatchlistSchema, compiledWatchlist);
}