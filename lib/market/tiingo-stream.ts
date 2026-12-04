import 'server-only';
// One upstream WebSocket to Tiingo's IEX feed per API key, shared by every open page. It subscribes only to the
// symbols someone is looking at right now, unsubscribes when the last viewer of a symbol leaves, and closes a
// minute after the last viewer of all. The browser never sees the key: pages read prices from
// /api/quotes/stream (Server-Sent Events), which listens here.

import { createHash } from 'node:crypto';
import {
    TIINGO_WS_URL,
    parseTiingoWsMessage,
    subscribeMessage,
    tiingoWsThreshold,
    unsubscribeMessage,
    type TiingoWsThreshold,
} from '@/lib/tiingo-ws';

export type StreamPrice = { ticker: string; price: number; t: number };
export type StreamStatus = 'up' | 'down';

type Listener = { tickers: Set<string>; onPrice: (p: StreamPrice) => void; onStatus: (s: StreamStatus) => void };

type SocketLike = {
    readyState: number;
    send(data: string): void;
    close(): void;
    onopen: ((ev: unknown) => void) | null;
    onmessage: ((ev: { data: unknown }) => void) | null;
    onclose: ((ev: unknown) => void) | null;
    onerror: ((ev: unknown) => void) | null;
};
export type SocketFactory = (url: string) => SocketLike;

const OPEN = 1;
const IDLE_CLOSE_MS = 60_000;
// Tiingo sends a heartbeat every 30 seconds; three missed means the socket is dead even if it looks open
const SILENCE_LIMIT_MS = 100_000;
const BACKOFF_MS = [5_000, 15_000, 60_000, 5 * 60_000];
// A refused key won't fix itself: try again in half an hour (or when the key changes, which is a new stream)
const AUTH_RETRY_MS = 30 * 60_000;

class TiingoStream {
    private socket: SocketLike | null = null;
    private subscriptionId: number | undefined;
    private readonly refs = new Map<string, number>();
    private sent = new Set<string>(); // tickers subscribed upstream on this socket
    private readonly listeners = new Set<Listener>();
    private readonly last = new Map<string, StreamPrice>();
    private status: StreamStatus = 'down';
    private attempts = 0;
    private lastMessageAt = 0;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;
    private idleTimer: ReturnType<typeof setTimeout> | null = null;
    private watchdog: ReturnType<typeof setInterval> | null = null;

    constructor(
        private readonly apiKey: string,
        private readonly threshold: TiingoWsThreshold,
        private readonly factory: SocketFactory,
        private readonly onEmpty: () => void,
    ) {}

    add(tickers: string[], onPrice: Listener['onPrice'], onStatus: Listener['onStatus']): () => void {
        const listener: Listener = { tickers: new Set(tickers), onPrice, onStatus };
        this.listeners.add(listener);
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.idleTimer = null;
        const added = [...listener.tickers].filter((t) => {
            const n = this.refs.get(t) ?? 0;
            this.refs.set(t, n + 1);
            return n === 0;
        });
        for (const t of listener.tickers) {
            const known = this.last.get(t);
            if (known) onPrice(known);
        }
        // Before Tiingo has answered the first subscribe there is no subscription to add to: the answer sends them
        if (this.socket?.readyState === OPEN && this.subscriptionId !== undefined && added.length) this.subscribe(added);
        else if (!this.socket && !this.retryTimer) this.connect();
        onStatus(this.status);

        return () => {
            if (!this.listeners.delete(listener)) return;
            const removed = [...listener.tickers].filter((t) => {
                const n = (this.refs.get(t) ?? 1) - 1;
                if (n > 0) this.refs.set(t, n);
                else this.refs.delete(t);
                return n <= 0;
            });
            const upstream = removed.filter((t) => this.sent.delete(t));
            if (upstream.length && this.subscriptionId !== undefined && this.socket?.readyState === OPEN) {
                this.send(unsubscribeMessage(this.apiKey, upstream, this.subscriptionId));
            }
            for (const t of removed) this.last.delete(t);
            if (!this.listeners.size) this.idleTimer = setTimeout(() => this.shutdown(), IDLE_CLOSE_MS);
        };
    }

    private subscribe(tickers: string[]) {
        for (const t of tickers) this.sent.add(t);
        this.send(subscribeMessage(this.apiKey, tickers, this.threshold, this.subscriptionId));
    }

    private send(data: string) {
        try {
            this.socket?.send(data);
        } catch {
            this.socket?.close();
        }
    }

    private setStatus(status: StreamStatus) {
        if (this.status === status) return;
        this.status = status;
        for (const l of this.listeners) l.onStatus(status);
    }

    private connect() {
        this.retryTimer = null;
        if (!this.listeners.size) return;
        let socket: SocketLike;
        try {
            socket = this.factory(TIINGO_WS_URL);
        } catch (e) {
            console.warn(`[tiingo-ws] could not open: ${e instanceof Error ? e.message : e}`);
            this.scheduleRetry();
            return;
        }
        this.socket = socket;
        this.subscriptionId = undefined;
        this.sent = new Set();
        socket.onopen = () => {
            this.lastMessageAt = Date.now();
            const tickers = [...this.refs.keys()];
            if (tickers.length) this.subscribe(tickers);
        };
        socket.onmessage = (ev) => this.handle(ev.data);
        socket.onerror = () => { /* onclose follows */ };
        socket.onclose = () => {
            if (this.socket !== socket) return;
            this.socket = null;
            this.subscriptionId = undefined;
            this.setStatus('down');
            this.scheduleRetry();
        };
        if (!this.watchdog) {
            this.watchdog = setInterval(() => {
                if (this.socket?.readyState === OPEN && Date.now() - this.lastMessageAt > SILENCE_LIMIT_MS) {
                    console.warn('[tiingo-ws] no heartbeat, reconnecting');
                    this.socket.close();
                }
            }, 30_000);
            (this.watchdog as { unref?: () => void }).unref?.();
        }
    }

    private scheduleRetry(delay?: number) {
        if (this.retryTimer || !this.listeners.size) return;
        const wait = delay ?? BACKOFF_MS[Math.min(this.attempts, BACKOFF_MS.length - 1)];
        this.attempts++;
        this.retryTimer = setTimeout(() => this.connect(), wait);
        (this.retryTimer as { unref?: () => void }).unref?.();
    }

    private handle(raw: unknown) {
        this.lastMessageAt = Date.now();
        const event = parseTiingoWsMessage(raw);
        if (!event) return;
        if (event.kind === 'subscribed') {
            const first = this.subscriptionId === undefined;
            this.subscriptionId = event.subscriptionId;
            this.attempts = 0;
            this.setStatus('up');
            // Tickers added while the first subscribe was in flight
            const pending = first ? [...this.refs.keys()].filter((t) => !this.sent.has(t)) : [];
            if (pending.length) this.subscribe(pending);
        } else if (event.kind === 'price') {
            if (!this.refs.has(event.ticker)) return;
            const price = { ticker: event.ticker, price: event.price, t: event.t };
            this.last.set(event.ticker, price);
            for (const l of this.listeners) if (l.tickers.has(event.ticker)) l.onPrice(price);
        } else if (event.kind === 'error') {
            // Never log the message verbatim beyond its first words: it could echo the request
            console.warn(`[tiingo-ws] error${event.auth ? ' (key refused or not entitled)' : ''}: ${event.message.slice(0, 80)}`);
            this.setStatus('down');
            if (event.auth) {
                const socket = this.socket;
                this.socket = null;
                socket?.close();
                this.scheduleRetry(AUTH_RETRY_MS);
            }
        }
    }

    private shutdown() {
        if (this.listeners.size) return;
        if (this.retryTimer) clearTimeout(this.retryTimer);
        if (this.watchdog) clearInterval(this.watchdog);
        this.retryTimer = null;
        this.watchdog = null;
        const socket = this.socket;
        this.socket = null;
        socket?.close();
        this.onEmpty();
    }

    // Tests only
    get state() {
        return { status: this.status, subscriptionId: this.subscriptionId, tickers: [...this.refs.keys()].sort(), open: !!this.socket };
    }
}

const streams = new Map<string, TiingoStream>();
let socketFactory: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

const fingerprint = (apiKey: string) => createHash('sha256').update(apiKey).digest('hex').slice(0, 8);

// Listen for prices of the given Tiingo tickers (upper case, as tiingoTicker() makes them). Returns the function
// that stops listening. onStatus tells whether the upstream feed is live, so a page can keep polling meanwhile.
export function listenToTiingo(apiKey: string, tickers: string[], onPrice: (p: StreamPrice) => void, onStatus: (s: StreamStatus) => void): () => void {
    const id = fingerprint(apiKey);
    let stream = streams.get(id);
    if (!stream) {
        stream = new TiingoStream(apiKey, tiingoWsThreshold(process.env.TIINGO_WS_THRESHOLD), socketFactory, () => streams.delete(id));
        streams.set(id, stream);
    }
    return stream.add(tickers, onPrice, onStatus);
}

// Tests only
export function setTiingoSocketFactory(factory: SocketFactory) {
    socketFactory = factory;
}
export function tiingoStreamState(apiKey: string) {
    return streams.get(fingerprint(apiKey))?.state ?? null;
}
export function resetTiingoStreams() {
    streams.clear();
}
