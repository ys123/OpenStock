import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// R26: reason cards ("decisions"), one numbered version per change, per user and stock. A change writes a new version;
// old ones are kept and shown. Required before a stock's first order.
export interface IDecision {
    userId: string;
    symbol: string;
    version: number;
    why: string;
    invalidators: string[]; // three conditions, facts about the company only (no prices)
    checklist: string[];    // what to look at when the stock is 30% under its average cost
    createdAt: Date;
}

const DecisionSchema = new Schema<IDecision>(
    {
        userId: { type: String, required: true },
        symbol: { type: String, required: true },
        version: { type: Number, required: true },
        why: { type: String, required: true },
        invalidators: { type: [String], required: true },
        checklist: { type: [String], required: true },
        createdAt: { type: Date, required: true },
    },
    { collection: 'decisions', versionKey: false }
);

DecisionSchema.index({ userId: 1, symbol: 1, version: 1 }, { unique: true });

const compiled: Model<IDecision> = (models?.Decision as Model<IDecision>) || model<IDecision>('Decision', DecisionSchema);

export function decisionModel(db: DbHandle): Model<IDecision> {
    return modelOn(db, 'Decision', DecisionSchema, compiled);
}
