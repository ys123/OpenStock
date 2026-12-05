'use server';

import { requireUserIdForRead } from '@/lib/better-auth/auth';
import { readCalendarExtras } from '@/lib/calendar/extras';
import { NO_EXTRAS, type CalendarExtras } from '@/lib/calendar/month';
import { nowInNewYork } from '@/lib/nyse-calendar';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// One shown month is at most 31 days; a wider range from the browser is refused rather than scanned
const MAX_RANGE_DAYS = 42;
const spanDays = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/** The month calendar's ex-dates, confirmed events and fill status (R8), for one shown month. */
export async function getCalendarExtras(from: string, to: string, buyDates: string[]): Promise<CalendarExtras> {
    try {
        const userId = await requireUserIdForRead();
        if (typeof from !== 'string' || typeof to !== 'string' || !DATE.test(from) || !DATE.test(to) || from > to) return NO_EXTRAS;
        const span = spanDays(from, to);
        if (!Number.isFinite(span) || span > MAX_RANGE_DAYS) return NO_EXTRAS;
        const dates = (Array.isArray(buyDates) ? buyDates : []).filter((d) => typeof d === 'string' && DATE.test(d) && d >= from && d <= to).sort().slice(0, 10);
        return await readCalendarExtras(userId, from, to, dates, nowInNewYork().date);
    } catch {
        return NO_EXTRAS;
    }
}
