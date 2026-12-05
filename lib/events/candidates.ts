// The rules around event candidates (T12/R6), apart from storage so they can be tested without a database:
//   - a candidate without an original sentence, a link or a valid date is not saved;
//   - an event already proposed, confirmed or rejected is never proposed again (same symbol, type, date and link);
//   - only a confirmed candidate goes into the events calendar.
import { EVENT_TYPES, type EventCandidate, type EventCandidateInput, type EventStatus } from '@/lib/events/types';

export type CalendarEntry = EventCandidateInput & { candidateId: string; confirmedAt: string };

export interface EventStore {
    /** Insert unless the key (userId, symbol, type, date, url) exists; true when inserted. */
    insertIfNew(userId: string, c: EventCandidateInput, createdAt: Date): Promise<boolean>;
    list(userId: string, status: EventStatus): Promise<EventCandidate[]>;
    get(userId: string, id: string): Promise<EventCandidate | null>;
    /** Move a proposed candidate to a decision; false when it was not proposed (already decided, or not found). */
    decide(userId: string, id: string, status: 'confirmed' | 'rejected', at: Date): Promise<boolean>;
    addToCalendar(userId: string, entry: CalendarEntry): Promise<void>;
    calendar(userId: string): Promise<CalendarEntry[]>;
}

const MAX_QUOTE = 2000;

export function validCandidate(c: EventCandidateInput): EventCandidateInput | null {
    const quote = String(c.quote ?? '').replace(/\s+/g, ' ').trim();
    const symbol = String(c.symbol ?? '').trim().toUpperCase();
    const url = String(c.url ?? '').trim();
    if (!quote || quote.length > MAX_QUOTE) return null;
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol)) return null;
    if (!(EVENT_TYPES as readonly string[]).includes(c.type)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || Number.isNaN(Date.parse(`${c.date}T00:00:00Z`))) return null;
    if (!/^https:\/\/[^\s]+$/.test(url)) return null;
    return { symbol, type: c.type, date: c.date, quote, url };
}

/** Save new proposals. Returns how many were new; rejected or already-known events are skipped. */
export async function proposeCandidates(store: EventStore, userId: string, candidates: EventCandidateInput[], now = new Date()) {
    let added = 0;
    let skipped = 0;
    for (const raw of candidates) {
        const c = validCandidate(raw);
        if (!c) { skipped++; continue; }
        if (await store.insertIfNew(userId, c, now)) added++;
        else skipped++;
    }
    return { added, skipped };
}

export async function confirmCandidate(store: EventStore, userId: string, id: string, now = new Date()): Promise<boolean> {
    const c = await store.get(userId, id);
    if (!c || c.status !== 'proposed') return false;
    if (!(await store.decide(userId, id, 'confirmed', now))) return false;
    await store.addToCalendar(userId, { symbol: c.symbol, type: c.type, date: c.date, quote: c.quote, url: c.url, candidateId: c.id, confirmedAt: now.toISOString() });
    return true;
}

export async function rejectCandidate(store: EventStore, userId: string, id: string, now = new Date()): Promise<boolean> {
    return store.decide(userId, id, 'rejected', now);
}
