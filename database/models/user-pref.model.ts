import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// Per-user switches kept on the server. focusMode (T10): hide live prices on the watchlist and stock pages.
// secContactEmail (R6): the contact SEC requires in the User-Agent of EDGAR requests.
// fundingSchedule (R9): the monthly funding day and its changes, each from a cycle on ('YYYY-MM'); empty = the 8th.
// withholdingRate (R27): US withholding on distributions for the after-tax total-return line, 0 to 0.3; unset = 0.3.
// focusHidesMarket (R30): focus mode hides /market and the watch view too. watchPromptAt: when /market last asked.
// stockShareTarget (R39): the reference stock share of the portfolio (0 < s < 1), for the /plan reminder; unset = none.
export interface IUserPref {
    userId: string;
    focusMode: boolean;
    secContactEmail?: string;
    fundingSchedule?: { from: string; day: number }[];
    withholdingRate?: number;
    focusHidesMarket?: boolean;
    watchPromptAt?: Date;
    stockShareTarget?: number | null;
}

const UserPrefSchema = new Schema<IUserPref>(
    {
        userId: { type: String, required: true, unique: true },
        focusMode: { type: Boolean, default: false },
        secContactEmail: { type: String },
        fundingSchedule: { type: [{ _id: false, from: { type: String, required: true }, day: { type: Number, required: true } }], default: undefined },
        withholdingRate: { type: Number, min: 0, max: 0.3 },
        focusHidesMarket: { type: Boolean },
        watchPromptAt: { type: Date },
        stockShareTarget: { type: Number, min: 0.01, max: 0.99, default: undefined },
    },
    { collection: 'user_prefs', versionKey: false, timestamps: true }
);

const compiled: Model<IUserPref> = (models?.UserPref as Model<IUserPref>) || model<IUserPref>('UserPref', UserPrefSchema);

export function userPrefModel(db: DbHandle): Model<IUserPref> {
    return modelOn(db, 'UserPref', UserPrefSchema, compiled);
}
