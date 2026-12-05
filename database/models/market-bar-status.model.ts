import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// Per tracked symbol (R18): when its daily bars were last requested from Tiingo, and the reason of the last failure, so
// Profile can say "last failed: 429, Dec 5 06:00" instead of just "no bars stored yet". Market data, shared by users.
export const BAR_FAILURE_REASONS = ['notFound', 'noData', 'rateLimited', 'network', 'invalidKey'] as const;
export type BarFailureReason = (typeof BAR_FAILURE_REASONS)[number];

export interface IMarketBarStatus {
    symbol: string;
    lastAttemptAt: Date;
    lastSuccessAt?: Date | null;
    lastError?: BarFailureReason | null;
    lastErrorAt?: Date | null;
}

const MarketBarStatusSchema = new Schema<IMarketBarStatus>(
    {
        symbol: { type: String, required: true },
        lastAttemptAt: { type: Date, required: true },
        lastSuccessAt: { type: Date, default: null },
        lastError: { type: String, enum: [...BAR_FAILURE_REASONS, null], default: null },
        lastErrorAt: { type: Date, default: null },
    },
    { collection: 'market_bar_status', versionKey: false }
);

MarketBarStatusSchema.index({ symbol: 1 }, { unique: true });

const compiled: Model<IMarketBarStatus> =
    (models?.MarketBarStatus as Model<IMarketBarStatus>) || model<IMarketBarStatus>('MarketBarStatus', MarketBarStatusSchema);

export function marketBarStatusModel(db: DbHandle): Model<IMarketBarStatus> {
    return modelOn(db, 'MarketBarStatus', MarketBarStatusSchema, compiled);
}
