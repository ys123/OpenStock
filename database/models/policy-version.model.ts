import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// Investment policy versions (T11): the full plan settings, the reason for the change (required), when it was made
// and when it takes effect. Versions are never edited or deleted.
export interface IPolicyVersion {
    userId: string;
    version: number;
    settings: { symbol: string; orderType: 'single' | 'ladder'; shares: 'whole' | 'frac'; coolingDays: number };
    reason: string;
    createdAt: Date;
    effectiveAt: Date;
}

const PolicyVersionSchema = new Schema<IPolicyVersion>(
    {
        userId: { type: String, required: true },
        version: { type: Number, required: true },
        settings: {
            symbol: { type: String, required: true },
            orderType: { type: String, enum: ['single', 'ladder'], required: true },
            shares: { type: String, enum: ['whole', 'frac'], required: true },
            coolingDays: { type: Number, required: true },
        },
        reason: { type: String, required: true },
        createdAt: { type: Date, required: true },
        effectiveAt: { type: Date, required: true },
    },
    { collection: 'policy_versions', versionKey: false }
);

PolicyVersionSchema.index({ userId: 1, version: 1 }, { unique: true });

const compiled: Model<IPolicyVersion> =
    (models?.PolicyVersion as Model<IPolicyVersion>) || model<IPolicyVersion>('PolicyVersion', PolicyVersionSchema);

export function policyVersionModel(db: DbHandle): Model<IPolicyVersion> {
    return modelOn(db, 'PolicyVersion', PolicyVersionSchema, compiled);
}
