// R21: the "why I want to buy it" note on a starred symbol. One line, at most MAX_NOTE characters.
export const MAX_NOTE = 200;

/** Newlines and runs of spaces collapse to one space; null when it is too long. */
export function normalizeNote(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const text = raw.replace(/\s+/g, ' ').trim();
    return text.length > MAX_NOTE ? null : text;
}
