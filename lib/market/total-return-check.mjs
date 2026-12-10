// R41: does R27's pre-tax total return agree with Tiingo's adjClose on the stored bars? Plain .mjs (no build step),
// shared by scripts/check-total-return.mjs and its test. Read only: the bars come in, nothing is fetched.
//
// R27 (lib/chart/series.ts buildSeries): prices restated in today's shares (splitFactor), and each distribution
// (divCash on its ex-date) reinvested at that day's close: index_t = shares_t × close_t, shares × (1 + div ÷ close).
// A distribution on the window's first bar is not counted (buying at that close misses it). Tiingo's adjClose folds
// splits and distributions into the price. Over the same window both gains should agree to within MAX_GAP_PP.

export const MAX_GAP_PP = 0.1;
export const WINDOWS = [
    { id: '1y', label: 'last 1 year', days: 365 },
    { id: '3y', label: 'last 3 years', days: 365 * 3 },
    { id: 'all', label: 'all stored', days: null },
];

const shift = (date, days) => {
    const t = new Date(`${date}T12:00:00Z`);
    t.setUTCDate(t.getUTCDate() + days);
    return t.toISOString().slice(0, 10);
};

/** Bars sorted by date, restated in the last bar's shares (same as R27's splitAdjusted). */
export function splitAdjusted(bars) {
    const sorted = [...bars].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const out = new Array(sorted.length);
    let factor = 1;
    for (let i = sorted.length - 1; i >= 0; i--) {
        const b = sorted[i];
        out[i] = { ...b, close: b.close / factor, divCash: (b.divCash || 0) / factor };
        const f = b.splitFactor > 0 ? b.splitFactor : 1;
        factor *= f;
    }
    return out.filter((b) => b.close > 0);
}

/** Gain of R27's pre-tax total return from the first bar on or after `from` to the last bar, as a fraction. */
export function totalReturnGain(adjusted, from) {
    const win = adjusted.filter((b) => b.date >= from);
    if (win.length < 2) return null;
    let shares = 1;
    for (let i = 1; i < win.length; i++) if (win[i].divCash > 0) shares *= 1 + win[i].divCash / win[i].close;
    return (shares * win.at(-1).close) / win[0].close - 1;
}

/** Gain of adjClose over the same window. */
export function adjCloseGain(adjusted, from) {
    const win = adjusted.filter((b) => b.date >= from);
    if (win.length < 2 || !(win[0].adjClose > 0) || !(win.at(-1).adjClose > 0)) return null;
    return win.at(-1).adjClose / win[0].adjClose - 1;
}

/**
 * One row per window: both gains in percent and their gap in percentage points. A window longer than the stored
 * history is skipped (null), except "all". ok = every row that ran is within MAX_GAP_PP.
 */
export function checkTotalReturn(bars) {
    const adjusted = splitAdjusted(bars);
    if (adjusted.length < 2) return { ok: false, rows: [], first: adjusted[0]?.date ?? null, last: adjusted[0]?.date ?? null, reason: 'fewer than 2 bars' };
    const first = adjusted[0].date;
    const last = adjusted.at(-1).date;
    const rows = WINDOWS.map((w) => {
        const from = w.days === null ? first : shift(last, -w.days);
        if (w.days !== null && from < first) return { ...w, from, skipped: true, trPct: null, adjPct: null, gapPp: null, ok: true };
        const tr = totalReturnGain(adjusted, from);
        const adj = adjCloseGain(adjusted, from);
        if (tr === null || adj === null) return { ...w, from, skipped: true, trPct: null, adjPct: null, gapPp: null, ok: true };
        const gapPp = (tr - adj) * 100;
        return { ...w, from, skipped: false, trPct: tr * 100, adjPct: adj * 100, gapPp, ok: Math.abs(gapPp) <= MAX_GAP_PP + 1e-9 };
    });
    return { ok: rows.some((r) => !r.skipped) && rows.every((r) => r.ok), rows, first, last, reason: null };
}

/** Printable lines for the script. */
export function formatCheck(symbol, result) {
    const pct = (x) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(4)}%`);
    const lines = [`Total return check ${symbol} · bars ${result.first ?? '—'} … ${result.last ?? '—'} · limit ${MAX_GAP_PP} pp`];
    if (result.reason) lines.push(`FAIL ${result.reason}`);
    for (const r of result.rows) {
        if (r.skipped) { lines.push(`SKIP ${r.label.padEnd(13)} history shorter than the window`); continue; }
        lines.push(`${(r.ok ? 'PASS' : 'FAIL').padEnd(4)} ${r.label.padEnd(13)} from ${r.from}  R27 pre-tax ${pct(r.trPct)}  adjClose ${pct(r.adjPct)}  gap ${r.gapPp >= 0 ? '+' : ''}${r.gapPp.toFixed(4)} pp`);
    }
    return lines;
}
