import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { orderSettingsModel } from '@/database/models/order-settings.model';
import { BOUNDARY_CHOICES, type BoundaryChoice, type BoundaryChoices } from '@/lib/boundary';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A user's boundary-week choices (R17). Server-side reader: it takes a user id, so it is never a server action. */
export async function readBoundaryChoices(userId: string): Promise<BoundaryChoices> {
    try {
        const db = await connectToDatabase();
        const row = await orderSettingsModel(db).findOne({ userId }, { boundary: 1 }).lean();
        const out: Record<string, BoundaryChoice> = {};
        for (const [last, v] of Object.entries(row?.boundary ?? {})) {
            if (DATE_RE.test(last) && BOUNDARY_CHOICES.includes(v?.choice)) out[last] = v.choice;
        }
        return out;
    } catch {
        return {};
    }
}
