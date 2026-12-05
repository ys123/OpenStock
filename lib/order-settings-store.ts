import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { orderSettingsModel } from '@/database/models/order-settings.model';
import { sanitizeOrderSettings, type OrderSettings } from '@/lib/order-settings';

// Server-side reader (not a server action: it takes a user id, so it must never be callable from the browser).
export async function readOrderSettings(userId: string): Promise<OrderSettings> {
    try {
        const db = await connectToDatabase();
        const row = await orderSettingsModel(db).findOne({ userId }, { settings: 1 }).lean();
        return sanitizeOrderSettings(row?.settings);
    } catch {
        return sanitizeOrderSettings(null);
    }
}
