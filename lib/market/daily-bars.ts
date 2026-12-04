// Daily OHLC bars (open and close only) from Yahoo Finance's chart endpoint, the same free source lib/sma.ts reads.
// The order calculator needs the last ~60 opening gaps (open_t / close_{t-1} - 1) and the last complete close, so
// unlike getDailyCloses this keeps each bar's exchange date and its open.

export type DailyBar = { date: string; open: number; close: number }; // date = exchange-local YYYY-MM-DD

type ChartJson = {
    chart?: {
        result?: Array<{
            meta?: { gmtoffset?: number };
            timestamp?: number[];
            indicators?: { quote?: Array<{ open?: (number | null)[]; close?: (number | null)[] }> };
        }>;
    };
};

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

// Bars oldest first, one per exchange date. Rows with a missing open or close (holidays, halts, the odd gap Yahoo
// leaves) are dropped; if a date repeats (Yahoo sometimes appends today's live bar twice) the later row wins.
export function barsFromChart(json: unknown): DailyBar[] | null {
    const result = (json as ChartJson)?.chart?.result?.[0];
    if (!result || !Array.isArray(result.timestamp)) return null;
    const offset = Number.isFinite(result.meta?.gmtoffset) ? result.meta!.gmtoffset! : 0;
    const quote = result.indicators?.quote?.[0] ?? {};
    const byDate = new Map<string, DailyBar>();
    result.timestamp.forEach((ts, i) => {
        const open = quote.open?.[i];
        const close = quote.close?.[i];
        if (!Number.isFinite(ts) || !positive(open) || !positive(close)) return;
        const date = new Date((ts + offset) * 1000).toISOString().slice(0, 10);
        byDate.set(date, { date, open, close });
    });
    return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Six months is ~125 trading days: enough for 60 gaps plus the previous close, with room for holidays.
// Cached for an hour and shared, like getDailyCloses. null = Yahoo unreachable (worth retrying); [] = no history.
export async function getDailyBars(symbol: string, range: '3mo' | '6mo' | '1y' = '6mo'): Promise<DailyBar[] | null> {
    const yahooSymbol = (symbol || '').trim().toUpperCase().replace('.', '-');
    if (!/^[A-Z][A-Z0-9-]{0,10}$/.test(yahooSymbol)) return [];
    try {
        const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1d&range=${range}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            next: { revalidate: 3600 },
            signal: AbortSignal.timeout(5000),
        });
        if (res.status === 404) return [];
        if (!res.ok) return null;
        return barsFromChart(await res.json()) ?? [];
    } catch (e) {
        console.error('Daily bars error', symbol, e instanceof Error ? e.message : e);
        return null;
    }
}
