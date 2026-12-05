// Parsers that turn an original document into event candidates (T12/R6). Each candidate carries the sentence it was
// read from, verbatim apart from collapsed whitespace; a candidate without one is never produced. No model is used
// here: these are the fixed formats of an SEC final prospectus (424B4), EDGAR's submissions index and Nasdaq's
// Nasdaq-100 reconstitution release. Scheduling and fetching belong to the agent (stage 3).
import type { EventCandidateInput } from '@/lib/events/types';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_ABBR = MONTHS.map((m) => m.slice(0, 3));

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "September 13, 2023" or "Dec. 22, 2025" → "2023-09-13". */
export function parseUsDate(text: string): string | null {
    const m = /\b([A-Z][a-z]{2,8})\.? (\d{1,2}), (\d{4})\b/.exec(text);
    if (!m) return null;
    const name = m[1].toLowerCase();
    let month = MONTHS.indexOf(name);
    if (month < 0) month = MONTH_ABBR.indexOf(name.slice(0, 3));
    if (month < 0 || (name.length > 3 && !MONTHS[month].startsWith(name))) return null;
    const day = Number(m[2]);
    const d = new Date(Date.UTC(Number(m[3]), month, day));
    if (d.getUTCMonth() !== month || d.getUTCDate() !== day) return null;
    return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

// Sentences of a plain-text document, whitespace collapsed. A period after an abbreviation ("Inc.", "Dec.") followed
// by a lower-case word or a digit does not end a sentence.
export function sentences(text: string): string[] {
    const flat = clean(text);
    const out: string[] = [];
    let start = 0;
    const re = /[.!?](?=\s+(?:["“(]?[A-Z]))/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(flat))) {
        const before = flat.slice(Math.max(start, m.index - 4), m.index + 1);
        if (/\b(?:Inc|Corp|Co|Ltd|No|Dec|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|U\.S)\.$/.test(before)) continue;
        out.push(flat.slice(start, m.index + 1).trim());
        start = m.index + 1;
    }
    const rest = flat.slice(start).trim();
    if (rest) out.push(rest);
    return out;
}

/**
 * A final prospectus (424B4): the lock-up ends N days after the date of the prospectus. Needs both the cover line
 * "The date of this prospectus is …" and a sentence naming the lock-up and its days; otherwise nothing.
 */
export function lockupFromProspectus(text: string, symbol: string, url: string): EventCandidateInput[] {
    const all = sentences(text);
    const cover = all.find((s) => /^The date of this prospectus is /i.test(s));
    const prospectusDate = cover ? parseUsDate(cover) : null;
    if (!prospectusDate) return [];
    const out: EventCandidateInput[] = [];
    const seen = new Set<number>();
    for (const s of all) {
        if (!/lock-?\s?up/i.test(s)) continue;
        const m = /(\d{2,3}) days after the date of this prospectus/i.exec(s);
        if (!m) continue;
        const days = Number(m[1]);
        if (seen.has(days)) continue;
        seen.add(days);
        out.push({ symbol: symbol.toUpperCase(), type: 'lockup_expiry', date: addDays(prospectusDate, days), quote: s, url });
    }
    return out;
}

/**
 * Nasdaq's annual (or ad hoc) Nasdaq-100 change release: the effective date from the opening sentence, and every
 * "Company (Nasdaq: TICKER)" in the sentence that adds or removes companies. The quote is the whole list sentence.
 */
export function nasdaq100Changes(text: string, url: string): EventCandidateInput[] {
    const all = sentences(text);
    const opening = all.find((s) => /\beffective\b/i.test(s) && /Nasdaq-100/i.test(s));
    const effectiveAt = opening ? /effective[^.]*?((?:[A-Z][a-z]+day, )?[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})/.exec(opening) : null;
    const date = effectiveAt ? parseUsDate(effectiveAt[1]) : null;
    if (!date) return [];
    const out: EventCandidateInput[] = [];
    for (const s of all) {
        const type = /will be added to the Index/i.test(s) ? 'index_add' : /will be removed from the Index/i.test(s) ? 'index_remove' : null;
        if (!type) continue;
        for (const m of s.matchAll(/\(Nasdaq: ([A-Z][A-Z.]{0,6})\)/g)) out.push({ symbol: m[1], type, date, quote: s, url });
    }
    return out;
}

type Submissions = {
    filings?: { recent?: { form?: string[]; filingDate?: string[]; accessionNumber?: string[]; primaryDocument?: string[]; primaryDocDescription?: string[] } };
    cik?: string | number;
};

/**
 * EDGAR `submissions/CIK##########.json`: Form 144 (proposed sale) and Form 4 (insider trade) filed on or after
 * `since`. EDGAR's index row is the original line here: the quote is the form, filing date and description as listed.
 */
export function insiderFilings(json: unknown, symbol: string, since: string): EventCandidateInput[] {
    const sub = (json ?? {}) as Submissions;
    const r = sub.filings?.recent;
    const cik = String(sub.cik ?? '').replace(/^0+/, '');
    if (!r?.form || !r.filingDate || !r.accessionNumber || !cik) return [];
    const out: EventCandidateInput[] = [];
    r.form.forEach((form, i) => {
        const type = form === '144' ? 'form144' : form === '4' ? 'form4' : null;
        const date = r.filingDate![i];
        const accession = r.accessionNumber![i];
        if (!type || !date || date < since || !accession) return;
        const description = clean(r.primaryDocDescription?.[i] ?? '');
        const doc = r.primaryDocument?.[i];
        const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}`;
        out.push({
            symbol: symbol.toUpperCase(),
            type,
            date,
            quote: `Form ${form} filed ${date}, accession ${accession}${description ? `: ${description}` : ''}`,
            url: doc ? `${folder}/${doc}` : `${folder}/${accession}-index.htm`,
        });
    });
    return out;
}
