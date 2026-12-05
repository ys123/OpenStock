import 'server-only';
import { readFundingSchedule } from '@/lib/funding';
import { readOrderSettings } from '@/lib/order-settings-store';
import type { PlanSchedule } from '@/lib/plan-dates';
import type { OrderSettings } from '@/lib/order-settings';

/** The one place the server reads a user's buy-date schedule (R15): funding day history + extra closed days.
 *  `settings`: order settings the caller has already read, to save a second read. */
export async function readPlanSchedule(userId: string, settings?: OrderSettings): Promise<PlanSchedule> {
    const [funding, s] = await Promise.all([readFundingSchedule(userId), settings ?? readOrderSettings(userId)]);
    return { funding, closed: new Set(s.closed) };
}
