'use client';

import { useEffect, useState } from "react";
import { isRealtime } from "@/lib/market-data";

// src: 'tiingo' on prices that came over the Tiingo stream (the order card says where its live price is from)
export type LiveQuote = { c?: number; d?: number; dp?: number; h?: number; l?: number; o?: number; pc?: number; t?: number; src?: 'tiingo' };
type Quotes = Record<string, LiveQuote | null>;

// After the server closes or refuses a stream (204 when no Tiingo key is set), try again this long later, and give
// up for this page view after a few tries that never got a message
const STREAM_RETRY_MS = 60_000;
const STREAM_MAX_FAILURES = 3;

// Keep whichever quote is newer: a streamed price must not be replaced by an older polled one
export function mergeQuotes(previous: Quotes, next: Quotes): Quotes {
    const out: Quotes = { ...previous };
    for (const [symbol, quote] of Object.entries(next)) {
        const prev = previous[symbol];
        if (prev?.c && quote?.c && (prev.t ?? 0) > (quote.t ?? 0)) {
            out[symbol] = { ...quote, ...prev };
        } else if (quote || !prev) {
            // The newer quote's source wins: a polled price laid over a streamed one is no longer "from the stream"
            const merged = quote ? { ...(prev ?? {}), ...quote, src: quote.src } : quote;
            // A streamed price without the day's change: work it out from the previous close we already have
            if (merged?.c && quote?.d === undefined && merged.pc) {
                merged.d = merged.c - merged.pc;
                merged.dp = (merged.d / merged.pc) * 100;
            }
            out[symbol] = merged;
        }
    }
    return out;
}

// Live prices for the symbols on screen, from two sources laid over the server-rendered quote:
// - Tiingo's IEX WebSocket through /api/quotes/stream (Server-Sent Events), when a Tiingo key is set, in any mode;
// - realtime mode only: polling the shared /api/quotes cache every 15 seconds while the tab is visible.
// In cached mode without a Tiingo key prices come from the server render and refresh hourly for everyone.
export function useLiveQuotes(symbols: string[], intervalMs = 15_000) {
    const [quotes, setQuotes] = useState<Quotes>({});
    const key = symbols.join(",");

    useEffect(() => {
        if (!key) return;
        let cancelled = false;
        const cleanups: (() => void)[] = [];

        if (typeof EventSource !== "undefined") {
            let source: EventSource | null = null;
            let retry: ReturnType<typeof setTimeout> | null = null;
            let failures = 0;
            const open = () => {
                retry = null;
                if (cancelled) return;
                source = new EventSource(`/api/quotes/stream?symbols=${encodeURIComponent(key)}`);
                source.addEventListener("status", () => { failures = 0; });
                source.addEventListener("quotes", (ev) => {
                    try {
                        const next = JSON.parse((ev as MessageEvent<string>).data) as Quotes;
                        for (const q of Object.values(next)) if (q) q.src = 'tiingo';
                        if (!cancelled) setQuotes((previous) => mergeQuotes(previous, next));
                    } catch { /* ignore a malformed event */ }
                });
                source.onerror = () => {
                    // CLOSED: the server said no (204, 401, 429); CONNECTING: the browser is already retrying
                    if (source?.readyState !== EventSource.CLOSED || cancelled || retry) return;
                    if (++failures < STREAM_MAX_FAILURES) retry = setTimeout(open, STREAM_RETRY_MS);
                };
            };
            open();
            cleanups.push(() => {
                source?.close();
                if (retry) clearTimeout(retry);
            });
        }

        if (isRealtime) {
            const load = async () => {
                if (document.visibilityState !== "visible") return;
                try {
                    const res = await fetch(`/api/quotes?symbols=${encodeURIComponent(key)}`);
                    if (res.ok && !cancelled) {
                        const next = (await res.json()) as Quotes;
                        if (!cancelled) setQuotes((previous) => mergeQuotes(previous, next));
                    }
                } catch { /* keep the last good prices */ }
            };
            const onVisibility = () => { if (document.visibilityState === "visible") load(); };
            const interval = setInterval(load, intervalMs);
            document.addEventListener("visibilitychange", onVisibility);
            cleanups.push(() => {
                clearInterval(interval);
                document.removeEventListener("visibilitychange", onVisibility);
            });
        }

        return () => {
            cancelled = true;
            cleanups.forEach((fn) => fn());
        };
    }, [key, intervalMs]);

    return quotes;
}
