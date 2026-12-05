import { Schema, model, models, type Model } from 'mongoose';
import { modelOn, type DbHandle } from '@/database/request-connection';
import { EVENT_TYPES, type EventType } from '@/lib/events/types';

// The events calendar (T12/R6): only events the user confirmed. The order card reads it in T13.
export interface ICalendarEvent {
    userId: string;
    symbol: string;
    type: EventType;
    date: string;
    quote: string;
    url: string;
    candidateId: string;
    confirmedAt: Date;
}

const CalendarEventSchema = new Schema<ICalendarEvent>(
    {
        userId: { type: String, required: true },
        symbol: { type: String, required: true },
        type: { type: String, enum: EVENT_TYPES, required: true },
        date: { type: String, required: true },
        quote: { type: String, required: true },
        url: { type: String, required: true },
        candidateId: { type: String, required: true },
        confirmedAt: { type: Date, required: true },
    },
    { collection: 'events_calendar', versionKey: false }
);

CalendarEventSchema.index({ userId: 1, candidateId: 1 }, { unique: true });
CalendarEventSchema.index({ userId: 1, symbol: 1, date: 1 });

const compiled: Model<ICalendarEvent> =
    (models?.CalendarEvent as Model<ICalendarEvent>) || model<ICalendarEvent>('CalendarEvent', CalendarEventSchema);

export function calendarEventModel(db: DbHandle): Model<ICalendarEvent> {
    return modelOn(db, 'CalendarEvent', CalendarEventSchema, compiled);
}
