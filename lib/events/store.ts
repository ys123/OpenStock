import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { eventCandidateModel } from '@/database/models/event-candidate.model';
import { calendarEventModel } from '@/database/models/events-calendar.model';
import type { CalendarEntry, EventStore } from '@/lib/events/candidates';
import type { EventCandidate } from '@/lib/events/types';

type Row = { _id: unknown; symbol: string; type: EventCandidate['type']; date: string; quote: string; url: string; status: EventCandidate['status']; createdAt: Date };
const toCandidate = (r: Row): EventCandidate => ({
    id: String(r._id), symbol: r.symbol, type: r.type, date: r.date, quote: r.quote, url: r.url, status: r.status, createdAt: new Date(r.createdAt).toISOString(),
});
const isObjectId = (id: string) => /^[a-f0-9]{24}$/i.test(id);

export const mongoEventStore: EventStore = {
    async insertIfNew(userId, c, createdAt) {
        const db = await connectToDatabase();
        const res = await eventCandidateModel(db).updateOne(
            { userId, symbol: c.symbol, type: c.type, date: c.date, url: c.url },
            { $setOnInsert: { quote: c.quote, status: 'proposed', createdAt } },
            { upsert: true },
        );
        return res.upsertedCount > 0;
    },
    async list(userId, status) {
        const db = await connectToDatabase();
        const rows = await eventCandidateModel(db).find({ userId, status }).sort({ date: 1, symbol: 1 }).limit(200).lean();
        return (rows as unknown as Row[]).map(toCandidate);
    },
    async get(userId, id) {
        if (!isObjectId(id)) return null;
        const db = await connectToDatabase();
        const row = await eventCandidateModel(db).findOne({ _id: id, userId }).lean();
        return row ? toCandidate(row as unknown as Row) : null;
    },
    async decide(userId, id, status, at) {
        if (!isObjectId(id)) return false;
        const db = await connectToDatabase();
        const res = await eventCandidateModel(db).updateOne({ _id: id, userId, status: 'proposed' }, { $set: { status, decidedAt: at } });
        return res.modifiedCount > 0;
    },
    async addToCalendar(userId, e) {
        const db = await connectToDatabase();
        await calendarEventModel(db).updateOne(
            { userId, candidateId: e.candidateId },
            { $setOnInsert: { symbol: e.symbol, type: e.type, date: e.date, quote: e.quote, url: e.url, confirmedAt: new Date(e.confirmedAt) } },
            { upsert: true },
        );
    },
    async calendar(userId) {
        const db = await connectToDatabase();
        const rows = await calendarEventModel(db).find({ userId }).sort({ date: 1 }).lean();
        return rows.map((r): CalendarEntry => ({
            symbol: r.symbol, type: r.type, date: r.date, quote: r.quote, url: r.url, candidateId: r.candidateId, confirmedAt: new Date(r.confirmedAt).toISOString(),
        }));
    },
};
