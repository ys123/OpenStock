// NYSE trading days and the weekly buy dates (requirements §3.4), by rule, with no API: the reference calculator's
// holidays(). Extra closures (rare: a national day of mourning, a storm) can be passed in by the caller.

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parts = (s: string) => s.split('-').map(Number) as [number, number, number];
const dowOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
export const dayOfWeek = (s: string) => dowOf(...parts(s));
export const addDays = (s: string, k: number) => {
    const [y, m, d] = parts(s);
    const t = new Date(Date.UTC(y, m - 1, d + k));
    return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
};
const nthDow = (y: number, m: number, wd: number, n: number) => ymd(y, m, 1 + ((wd - dowOf(y, m, 1) + 7) % 7) + (n - 1) * 7);
const lastDow = (y: number, m: number, wd: number) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return ymd(y, m, last - ((dowOf(y, m, last) - wd + 7) % 7));
};
function easter(y: number) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return ymd(y, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}

export type Holiday = 'newYear' | 'mlk' | 'presidents' | 'goodFriday' | 'memorial' | 'juneteenth' | 'independence' | 'labor' | 'thanksgiving' | 'christmas';
const cache = new Map<number, Record<string, Holiday>>();

/** Full-day NYSE closures for a year, by the exchange's fixed rules. */
export function nyseHolidays(y: number): Record<string, Holiday> {
    const hit = cache.get(y);
    if (hit) return hit;
    const H: Record<string, Holiday> = {};
    const fixed = (m: number, d: number, name: Holiday, satToFri = true) => {
        const w = dowOf(y, m, d);
        let s = ymd(y, m, d);
        if (w === 6) { if (!satToFri) return; s = addDays(s, -1); } else if (w === 0) s = addDays(s, 1);
        H[s] = name;
    };
    fixed(1, 1, 'newYear', false); // a Saturday New Year's Day is not moved to Friday
    H[nthDow(y, 1, 1, 3)] = 'mlk';
    H[nthDow(y, 2, 1, 3)] = 'presidents';
    H[addDays(easter(y), -2)] = 'goodFriday';
    H[lastDow(y, 5, 1)] = 'memorial';
    if (y >= 2022) fixed(6, 19, 'juneteenth');
    fixed(7, 4, 'independence');
    H[nthDow(y, 9, 1, 1)] = 'labor';
    H[nthDow(y, 11, 4, 4)] = 'thanksgiving';
    fixed(12, 25, 'christmas');
    cache.set(y, H);
    return H;
}

export const holidayOn = (s: string): Holiday | null => nyseHolidays(Number(s.slice(0, 4)))[s] ?? null;

export function isTradingDay(s: string, extraClosed: ReadonlySet<string> = new Set()): boolean {
    const w = dayOfWeek(s);
    return w !== 0 && w !== 6 && !holidayOn(s) && !extraClosed.has(s);
}

export const nextTradingDay = (s: string, extraClosed?: ReadonlySet<string>) => {
    while (!isTradingDay(s, extraClosed)) s = addDays(s, 1);
    return s;
};
const mondayOf = (s: string) => addDays(s, -((dayOfWeek(s) + 6) % 7));

export const FIRST_CYCLE = '2026-12'; // weekly buying starts with the December 2026 round

/** One funding cycle (keyed by its month): d1 = first trading day on or after the 10th, then the first trading day
 *  of each following Monday–Friday week, while before the next month's d1. Empty before FIRST_CYCLE. */
export function buyDates(y: number, m: number, extraClosed?: ReadonlySet<string>): string[] {
    if (ymd(y, m, 1).slice(0, 7) < FIRST_CYCLE) return [];
    const d1 = nextTradingDay(ymd(y, m, 10), extraClosed);
    const [ny, nm] = m === 12 ? [y + 1, 1] : [y, m + 1];
    const nd1 = nextTradingDay(ymd(ny, nm, 10), extraClosed);
    const list = [d1];
    for (let wk = addDays(mondayOf(d1), 7); wk < nd1; wk = addDays(wk, 7)) {
        let s = wk;
        let k = 0;
        while (k < 5 && !isTradingDay(s, extraClosed)) { s = addDays(s, 1); k++; }
        if (k < 5 && s < nd1) list.push(s);
    }
    return list;
}

export const shiftMonth = (y: number, m: number, k: number): [number, number] => {
    const t = y * 12 + (m - 1) + k;
    return [Math.floor(t / 12), (t % 12) + 1];
};

export type Cycle = { key: string; year: number; month: number; dates: string[]; next: string };

/** The cycle holding the next buy on or after `today`. */
export function currentCycle(today: string, extraClosed?: ReadonlySet<string>): Cycle | null {
    const [y, m] = parts(today);
    for (let k = -1; k <= 1; k++) {
        const [cy, cm] = shiftMonth(y, m, k);
        const dates = buyDates(cy, cm, extraClosed);
        const next = dates.find((d) => d >= today);
        if (next) return { key: `${cy}-${pad(cm)}`, year: cy, month: cm, dates, next };
    }
    return null;
}

/** The cycle a date's buy belongs to, if it is a buy date. */
export function cycleOfDate(s: string, extraClosed?: ReadonlySet<string>) {
    const [y, m] = parts(s);
    for (let k = -1; k <= 0; k++) {
        const [cy, cm] = shiftMonth(y, m, k);
        const dates = buyDates(cy, cm, extraClosed);
        if (dates.includes(s)) return { key: `${cy}-${pad(cm)}`, year: cy, month: cm, dates };
    }
    return null;
}

/** Today's date in New York, and minutes since midnight there. */
export function nowInNewYork(now = new Date()) {
    const p: Record<string, string> = {};
    for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now)) p[x.type] = x.value;
    return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
