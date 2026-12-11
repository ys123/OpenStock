import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// Investment policy versions (T11): the full plan settings, the reason for the change (required), when it was made
// and when it takes effect. Versions are never edited or deleted.
export interface IPolicyVersion {
    userId: string;
    version: number;
    settings: {
        symbol: string; orderType: 'single' | 'ladder'; shares: 'whole' | 'frac'; coolingDays: number;
        // Added in R1; versions saved before have neither, and are read with defaults (lib/policy.ts withDefaults)
        singleStockLimit?: number;
        etfTargets?: { symbol: string; weight: number }[];
        stockPlans?: { symbol: string; lossBudgetCents: number; totalBuys: number; startWeek: string }[];
    };
    reason: string;
    createdAt: Date;
    effectiveAt: Date;
    /** R57: the pre-add check of every ETF this version adds to the basket, as it read when saved (lib/etf-check.ts EtfPreCheck, or null when it could not run) */
    preAddCheck?: Record<string, unknown>;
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
            singleStockLimit: { type: Number },
            etfTargets: { type: [{ _id: false, symbol: String, weight: Number }], default: undefined },
            stockPlans: { type: [{ _id: false, symbol: String, lossBudgetCents: Number, totalBuys: Number, startWeek: String }], default: undefined },
        },
        reason: { type: String, required: true },
        createdAt: { type: Date, required: true },
        effectiveAt: { type: Date, required: true },
        preAddCheck: { type: Schema.Types.Mixed, default: undefined },
    },
    { collection: 'policy_versions', versionKey: false }
);

PolicyVersionSchema.index({ userId: 1, version: 1 }, { unique: true });

const compiled: Model<IPolicyVersion> =
    (models?.PolicyVersion as Model<IPolicyVersion>) || model<IPolicyVersion>('PolicyVersion', PolicyVersionSchema);

export function policyVersionModel(db: DbHandle): Model<IPolicyVersion> {
    return modelOn(db, 'PolicyVersion', PolicyVersionSchema, compiled);
}
