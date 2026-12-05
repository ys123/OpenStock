// Event candidates (T12/R6): proposals taken from an original document, each with the sentence it came from and a
// link. A candidate is only a proposal; the user confirms it into the events calendar, or rejects it for good.
export const EVENT_TYPES = ['lockup_expiry', 'form144', 'form4', 'index_add', 'index_remove', 'earnings'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const EVENT_STATUSES = ['proposed', 'confirmed', 'rejected'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export type EventCandidateInput = {
    symbol: string;
    type: EventType;
    date: string; // YYYY-MM-DD, the day the event takes effect
    quote: string; // the original sentence, verbatim
    url: string;
};

export type EventCandidate = EventCandidateInput & { id: string; status: EventStatus; createdAt: string };
