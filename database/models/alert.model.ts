import { Schema, model, models, type Document, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

export interface IAlert extends Document {
    userId: string;
    symbol: string;
    targetPrice: number;
    condition: 'ABOVE' | 'BELOW';
    // Absent on older alerts, which are all fixed-price ones. 'SMA': a moving-average alert saved before R21, kept
    // for the list only (retired, never fires; see lib/alerts.ts). New alerts are always fixed-price.
    target?: 'PRICE' | 'SMA';
    smaPeriod?: number;
    lastSide?: 'ABOVE' | 'BELOW';
    active: boolean;
    triggered: boolean;
    expiresAt: Date;
    createdAt: Date;
}

const AlertSchema = new Schema<IAlert>(
    {
        userId: { type: String, required: true, index: true },
        symbol: { type: String, required: true, uppercase: true, trim: true },
        targetPrice: { type: Number, required: true },
        condition: { type: String, enum: ['ABOVE', 'BELOW'], required: true },
        target: { type: String, enum: ['PRICE', 'SMA'] },
        smaPeriod: { type: Number },
        lastSide: { type: String, enum: ['ABOVE', 'BELOW'] },
        active: { type: Boolean, default: true },
        triggered: { type: Boolean, default: false },
        expiresAt: {
            type: Date,
            default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000), // 90 days from now
        },
        createdAt: { type: Date, default: Date.now },
    },
    { timestamps: true }
);

const compiledAlert: Model<IAlert> = (models?.Alert as Model<IAlert>) || model<IAlert>('Alert', AlertSchema);

export const Alert: Model<IAlert> = compiledAlert;

export function alertModel(db: DbHandle): Model<IAlert> {
    return modelOn(db, 'Alert', AlertSchema, compiledAlert);
}
