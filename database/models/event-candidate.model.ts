import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';
import { EVENT_STATUSES, EVENT_TYPES, type EventStatus, type EventType } from '@/lib/events/types';

// Event candidates (T12/R6): proposed from an original document, confirmed or rejected by the user. A rejected row is
// kept, and the unique key (user, symbol, type, date, url) stops the same event being proposed again.
export interface IEventCandidate {
    userId: string;
    symbol: string;
    type: EventType;
    date: string;
    quote: string;
    url: string;
    status: EventStatus;
    createdAt: Date;
    decidedAt?: Date;
}

const EventCandidateSchema = new Schema<IEventCandidate>(
    {
        userId: { type: String, required: true },
        symbol: { type: String, required: true },
        type: { type: String, enum: EVENT_TYPES, required: true },
        date: { type: String, required: true },
        quote: { type: String, required: true },
        url: { type: String, required: true },
        status: { type: String, enum: EVENT_STATUSES, required: true, default: 'proposed' },
        createdAt: { type: Date, required: true },
        decidedAt: { type: Date },
    },
    { collection: 'event_candidates', versionKey: false }
);

EventCandidateSchema.index({ userId: 1, symbol: 1, type: 1, date: 1, url: 1 }, { unique: true });
EventCandidateSchema.index({ userId: 1, status: 1, date: 1 });

const compiled: Model<IEventCandidate> =
    (models?.EventCandidate as Model<IEventCandidate>) || model<IEventCandidate>('EventCandidate', EventCandidateSchema);

export function eventCandidateModel(db: DbHandle): Model<IEventCandidate> {
    return modelOn(db, 'EventCandidate', EventCandidateSchema, compiled);
}
