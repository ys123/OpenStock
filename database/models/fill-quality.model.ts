import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// R56: the one number fill quality keeps per buy fill: that day's IEX volume-weighted average (Power only), worked out
// once from Tiingo's 5-minute IEX bars after the close. The minute bars themselves are never stored (R54). A row with
// iexVwap null means it was tried and there was nothing: it is not tried again.
export interface IFillQuality {
    userId: string;
    fillId: string;
    symbol: string;
    date: string;            // the fill's effective date, New York
    iexVwap: number | null;  // dollars, IEX volume only (not the whole market)
    attemptedAt: Date;
}

const FillQualitySchema = new Schema<IFillQuality>(
    {
        userId: { type: String, required: true },
        fillId: { type: String, required: true },
        symbol: { type: String, required: true },
        date: { type: String, required: true },
        iexVwap: { type: Number, default: null },
        attemptedAt: { type: Date, required: true },
    },
    { collection: 'review_fill_quality', versionKey: false }
);

FillQualitySchema.index({ userId: 1, fillId: 1 }, { unique: true });

const compiled: Model<IFillQuality> =
    (models?.FillQuality as Model<IFillQuality>) || model<IFillQuality>('FillQuality', FillQualitySchema);

export function fillQualityModel(db: DbHandle): Model<IFillQuality> {
    return modelOn(db, 'FillQuality', FillQualitySchema, compiled);
}
