import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';

// Per-user switches kept on the server. focusMode (T10): hide live prices on the watchlist and stock pages.
// secContactEmail (R6): the contact SEC requires in the User-Agent of EDGAR requests.
export interface IUserPref {
    userId: string;
    focusMode: boolean;
    secContactEmail?: string;
}

const UserPrefSchema = new Schema<IUserPref>(
    {
        userId: { type: String, required: true, unique: true },
        focusMode: { type: Boolean, default: false },
        secContactEmail: { type: String },
    },
    { collection: 'user_prefs', versionKey: false, timestamps: true }
);

const compiled: Model<IUserPref> = (models?.UserPref as Model<IUserPref>) || model<IUserPref>('UserPref', UserPrefSchema);

export function userPrefModel(db: DbHandle): Model<IUserPref> {
    return modelOn(db, 'UserPref', UserPrefSchema, compiled);
}
