import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { userPrefModel } from '@/database/models/user-pref.model';
import { validFundingDay, type FundingChange } from '@/lib/nyse-calendar';

// The user's funding schedule (R9), the one source every buy-date caller reads: /plan, the Overview order card and
// next buy date, the off-plan check and (later) the month calendar and the agent. Empty = the default 8th.
export async function readFundingSchedule(userId: string): Promise<FundingChange[]> {
    try {
        const db = await connectToDatabase();
        const pref = await userPrefModel(db).findOne({ userId }, { fundingSchedule: 1 }).lean();
        return (pref?.fundingSchedule ?? [])
            .filter((c) => /^\d{4}-\d{2}$/.test(c.from) && validFundingDay(c.day) !== null)
            .map((c) => ({ from: c.from, day: c.day }))
            .sort((a, b) => (a.from < b.from ? -1 : 1));
    } catch {
        return [];
    }
}
