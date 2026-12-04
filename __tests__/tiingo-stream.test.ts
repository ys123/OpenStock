import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseTiingoWsMessage, subscribeMessage, tiingoWsThreshold, unsubscribeMessage } from '@/lib/tiingo-ws';
import { listenToTiingo, resetTiingoStreams, setTiingoSocketFactory, tiingoStreamState } from '@/lib/market/tiingo-stream';
import { mergeQuotes } from '@/hooks/useLiveQuotes';

describe('Tiingo WebSocket messages', () => {
    it('builds subscribe and unsubscribe messages with lower-case tickers', () => {
        expect(JSON.parse(subscribeMessage('k', ['SCHD', 'BRK-B'], 6))).toEqual({
            eventName: 'subscribe', authorization: 'k', eventData: { thresholdLevel: 6, tickers: ['schd', 'brk-b'] },
        });
        expect(JSON.parse(subscribeMessage('k', ['JEPQ'], 6, 61)).eventData.subscriptionId).toBe(61);
        expect(JSON.parse(unsubscribeMessage('k', ['JEPQ'], 61))).toEqual({
            eventName: 'unsubscribe', authorization: 'k', eventData: { subscriptionId: 61, tickers: ['jepq'] },
        });
        expect(tiingoWsThreshold(undefined)).toBe(6);
        expect(tiingoWsThreshold('5')).toBe(5);
        expect(tiingoWsThreshold('3')).toBe(6);
    });

    it('reads subscriptions, heartbeats and errors', () => {
        expect(parseTiingoWsMessage('{"data":{"subscriptionId":61},"response":{"message":"Success","code":200},"messageType":"I"}'))
            .toEqual({ kind: 'subscribed', subscriptionId: 61 });
        expect(parseTiingoWsMessage({ response: { message: 'HeartBeat', code: 200 }, messageType: 'H' })).toEqual({ kind: 'heartbeat' });
        expect(parseTiingoWsMessage({ response: { message: 'Invalid authorization token', code: 401 }, messageType: 'E' }))
            .toMatchObject({ kind: 'error', auth: true });
        expect(parseTiingoWsMessage('not json')).toBeNull();
    });

    it('reads reference prices (threshold 6) and trades or quote mids (5 and 0)', () => {
        expect(parseTiingoWsMessage({ service: 'iex', messageType: 'A', data: ['2026-12-04T15:30:00.123+00:00', 'schd', 27.52] }))
            .toEqual({ kind: 'price', ticker: 'SCHD', price: 27.52, t: Date.parse('2026-12-04T15:30:00Z') / 1000 });
        const trade = ['T', '2026-12-04T15:30:01+00:00', 1, 'jepq', null, null, null, null, null, 58.1, 100, 0, 0, 0, 0, 0];
        expect(parseTiingoWsMessage({ service: 'iex', messageType: 'A', data: trade })).toMatchObject({ ticker: 'JEPQ', price: 58.1 });
        const quote = ['Q', '2026-12-04T15:30:02+00:00', 1, 'jepq', 100, 58, 58.05, 58.1, 100, null, null, 0, 0, null, null, null];
        expect(parseTiingoWsMessage({ service: 'iex', messageType: 'A', data: quote })).toMatchObject({ ticker: 'JEPQ', price: 58.05 });
        expect(parseTiingoWsMessage({ service: 'iex', messageType: 'A', data: ['B', '2026-12-04T15:30:03+00:00', 1, 'jepq'] })).toBeNull();
    });
});

class FakeSocket {
    static all: FakeSocket[] = [];
    readyState = 0;
    sent: unknown[] = [];
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    constructor(public url: string) { FakeSocket.all.push(this); }
    send(data: string) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; this.onclose?.({}); }
    open() { this.readyState = 1; this.onopen?.({}); }
    receive(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}

const KEY = 'tiingo-key-1234';
const subscribed = (id: number) => ({ data: { subscriptionId: id }, response: { message: 'Success', code: 200 }, messageType: 'I' });
const price = (ticker: string, p: number) => ({ service: 'iex', messageType: 'A', data: ['2026-12-04T15:30:00+00:00', ticker.toLowerCase(), p] });

describe('shared Tiingo stream', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        FakeSocket.all = [];
        resetTiingoStreams();
        setTiingoSocketFactory((url) => new FakeSocket(url));
    });
    afterEach(() => vi.useRealTimers());

    it('opens one connection for every page, subscribes once per ticker and relays prices', () => {
        const a = vi.fn();
        const b = vi.fn();
        const stopA = listenToTiingo(KEY, ['SCHD', 'JEPQ'], a, vi.fn());
        const socket = FakeSocket.all[0];
        expect(socket.url).toBe('wss://api.tiingo.com/iex');
        socket.open();
        expect(socket.sent).toEqual([{ eventName: 'subscribe', authorization: KEY, eventData: { thresholdLevel: 6, tickers: ['schd', 'jepq'] } }]);
        socket.receive(subscribed(7));

        const stopB = listenToTiingo(KEY, ['JEPQ', 'DIVO'], b, vi.fn());
        expect(FakeSocket.all).toHaveLength(1);
        expect(socket.sent[1]).toEqual({ eventName: 'subscribe', authorization: KEY, eventData: { thresholdLevel: 6, tickers: ['divo'], subscriptionId: 7 } });

        socket.receive(price('JEPQ', 58.1));
        socket.receive(price('SCHD', 27.5));
        expect(a).toHaveBeenCalledTimes(2);
        expect(b).toHaveBeenCalledWith({ ticker: 'JEPQ', price: 58.1, t: expect.any(Number) });
        expect(b).toHaveBeenCalledTimes(1);

        stopA();
        expect(socket.sent[2]).toEqual({ eventName: 'unsubscribe', authorization: KEY, eventData: { subscriptionId: 7, tickers: ['schd'] } });
        expect(tiingoStreamState(KEY)?.tickers).toEqual(['DIVO', 'JEPQ']);

        stopB();
        vi.advanceTimersByTime(60_000);
        expect(socket.readyState).toBe(3);
        expect(tiingoStreamState(KEY)).toBeNull();
    });

    it('subscribes tickers added before Tiingo answered, after it answers', () => {
        listenToTiingo(KEY, ['SCHD'], vi.fn(), vi.fn());
        const socket = FakeSocket.all[0];
        socket.open();
        listenToTiingo(KEY, ['QQQI'], vi.fn(), vi.fn());
        expect(socket.sent).toHaveLength(1);
        socket.receive(subscribed(9));
        expect(socket.sent[1]).toMatchObject({ eventData: { tickers: ['qqqi'], subscriptionId: 9 } });
        socket.receive(subscribed(9));
        expect(socket.sent).toHaveLength(2);
    });

    it('reconnects after a drop and tells pages the feed is down meanwhile', () => {
        const status = vi.fn();
        listenToTiingo(KEY, ['SCHD'], vi.fn(), status);
        FakeSocket.all[0].open();
        FakeSocket.all[0].receive(subscribed(1));
        expect(status).toHaveBeenLastCalledWith('up');
        FakeSocket.all[0].close();
        expect(status).toHaveBeenLastCalledWith('down');
        vi.advanceTimersByTime(5_000);
        expect(FakeSocket.all).toHaveLength(2);
        FakeSocket.all[1].open();
        expect(FakeSocket.all[1].sent[0]).toMatchObject({ eventData: { tickers: ['schd'] } });
    });

    it('waits half an hour after Tiingo refuses the key', () => {
        listenToTiingo(KEY, ['SCHD'], vi.fn(), vi.fn());
        FakeSocket.all[0].open();
        FakeSocket.all[0].receive({ response: { message: 'Invalid authorization token', code: 401 }, messageType: 'E' });
        vi.advanceTimersByTime(5 * 60_000);
        expect(FakeSocket.all).toHaveLength(1);
        vi.advanceTimersByTime(25 * 60_000);
        expect(FakeSocket.all).toHaveLength(2);
    });

    it('reconnects when the heartbeat stops', () => {
        listenToTiingo(KEY, ['SCHD'], vi.fn(), vi.fn());
        FakeSocket.all[0].open();
        vi.advanceTimersByTime(120_000);
        expect(FakeSocket.all[0].readyState).toBe(3);
    });
});

describe('mergeQuotes', () => {
    it('keeps a newer streamed price over an older polled one', () => {
        const streamed = { SCHD: { c: 27.6, t: 200, pc: 27, d: 0.6, dp: 2.2 } };
        const polled = { SCHD: { c: 27.5, t: 100, pc: 27, d: 0.5, dp: 1.85, h: 28 } };
        expect(mergeQuotes(streamed, polled).SCHD).toMatchObject({ c: 27.6, h: 28 });
    });

    it('works out the change for a streamed price from the previous close', () => {
        const merged = mergeQuotes({ SCHD: { c: 27.5, t: 100, pc: 27, d: 0.5, dp: 1.85 } }, { SCHD: { c: 28, t: 200 } });
        expect(merged.SCHD).toMatchObject({ c: 28, d: 1 });
        expect(merged.SCHD!.dp).toBeCloseTo(3.7037, 3);
    });
});
