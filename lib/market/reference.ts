import 'server-only';
// The reference price for an order (the last complete session's close, Schwab's "At Close") and the limit markup
// from the last 60 opening gaps. Yahoo daily bars first, then Tiingo's end-of-day prices, then Twelve Data's time_series, each when a key is set.

import { getDailyBarsWithSource, type DailyBar } from '@/lib/market/daily-bars';
import { gapsFromBars, markupFromGaps } from '@/lib/order-calc';
import { nowInNewYork } from '@/lib/nyse-calendar';
import { getApiKey } from '@/lib/secrets/api-keys';
import { TWELVE_DATA_URL } from '@/lib/actions/fundamentals.helpers';

export type Reference = { symbol: string; date: string; closeCents: number; markup: number; gaps: number; source: 'yahoo' | 'tiingo' | 'twelvedata' };

// Today's bar is still forming until the close (16:00 New York, plus a few minutes for the final print).
export function lastCompleteIndex(bars: readonly DailyBar[], now = new Date()): number {
    const ny = nowInNewYork(now);
    let i = bars.length - 1;
    while (i >= 0 && (bars[i].date > ny.date || (bars[i].date === ny.date && ny.minutes < 16 * 60 + 5))) i--;
    return i;
}

export function referenceFromBars(symbol: string, bars: readonly DailyBar[], source: Reference['source'], now = new Date()): Reference | null {
    const i = lastCompleteIndex(bars, now);
    if (i < 0) return null;
    const gaps = gapsFromBars(bars, i);
    return { symbol, date: bars[i].date, closeCents: Math.round(bars[i].close * 100), markup: markupFromGaps(gaps), gaps: gaps.length, source };
}

type TdSeries = { values?: { datetime?: string; open?: string; close?: string }[]; status?: string };

async function twelveDataBars(symbol: string): Promise<DailyBar[] | null> {
    const key = await getApiKey('twelvedata');
    if (!key) return null;
    const url = new URL(`${TWELVE_DATA_URL}/time_series`);
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('interval', '1day');
    url.searchParams.set('outputsize', '62');
    try {
        const res = await fetch(url.toString(), { headers: { Authorization: `apikey ${key}` }, next: { revalidate: 600 }, signal: AbortSignal.timeout(6000) });
        if (!res.ok) return null;
        const body = (await res.json()) as TdSeries;
        if (body.status === 'error' || !Array.isArray(body.values)) return null;
        return body.values
            .map((v) => ({ date: String(v.datetime ?? '').slice(0, 10), open: Number(v.open), close: Number(v.close) }))
            .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && b.open > 0 && b.close > 0)
            .reverse();
    } catch {
        return null;
    }
}

export async function getReference(symbol: string): Promise<Reference | null> {
    const daily = await getDailyBarsWithSource(symbol, '6mo');
    const fromDaily = daily && daily.bars.length ? referenceFromBars(symbol, daily.bars, daily.source) : null;
    if (fromDaily) return fromDaily;
    const td = await twelveDataBars(symbol);
    return td && td.length ? referenceFromBars(symbol, td, 'twelvedata') : null;
}
