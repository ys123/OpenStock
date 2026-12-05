import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';
import type { OrderSettings } from '@/lib/order-settings';

// The weekly order's settings per user (R12), so every browser shows the same order. Sanitized before writing.
export interface IOrderSettings {
    userId: string;
    settings: OrderSettings;
    updatedAt: Date;
}

const OrderSettingsSchema = new Schema<IOrderSettings>(
    {
        userId: { type: String, required: true, unique: true },
        settings: { type: Schema.Types.Mixed, required: true },
    },
    { collection: 'order_settings', versionKey: false, timestamps: { createdAt: false, updatedAt: true }, minimize: false }
);

const compiled: Model<IOrderSettings> =
    (models?.OrderSettings as Model<IOrderSettings>) || model<IOrderSettings>('OrderSettings', OrderSettingsSchema);

export function orderSettingsModel(db: DbHandle): Model<IOrderSettings> {
    return modelOn(db, 'OrderSettings', OrderSettingsSchema, compiled);
}
