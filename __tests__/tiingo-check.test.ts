import { describe, expect, it, vi } from 'vitest';
import { runTiingoCheck, scrub } from '@/lib/market/tiingo-check.mjs';

const KEY = 'secret-tiingo-key-9876';
const ROWS = [
    { date: '2026-12-03T00:00:00.000Z', open: 50, low: 49, close: 51, adjClose: 51, divCash: 0, splitFactor: 1 },
    { date: '2026-12-04T00:00:00.000Z', open: 51, low: 50, close: 52, adjClose: 52, divCash: 0.6, splitFactor: 1 },
];
const SATURDAY = () => new Date('2026-12-05T15:00:00Z');
const WEDNESDAY_OPEN = () => new Date('2026-12-09T16:00:00Z'); // 11:00 in New York

type Listener = (ev: { data?: string; message?: string }) => void;
type Scripted = { message(body: unknown): void };
function fakeSocket(script: (ws: Scripted) => void) {
    const sent: string[] = [];
    class FakeWs {
        listeners: Record<string, Listener[]> = {};
        constructor(public url: string) { setTimeout(() => { this.emit('open', {}); script(this); }, 0); }
        addEventListener(type: string, fn: Listener) { (this.listeners[type] ??= []).push(fn); }
        send(text: string) { sent.push(text); }
        close() { this.emit('close', {}); }
        emit(type: string, ev: { data?: string; message?: string }) { for (const fn of this.listeners[type] ?? []) fn(ev); }
        message(body: unknown) { this.emit('message', { data: JSON.stringify(body) }); }
    }
    return { FakeWs, sent };
}
const subscribed = { messageType: 'I', data: { subscriptionId: 7 }, response: { code: 200, message: 'Success' } };

describe('Tiingo connection check (R13, B35/B36)', () => {
    it('passes on a closed market once connected and subscribed, without the key in any result', async () => {
        const fetch = vi.fn(async () => new Response(JSON.stringify(ROWS), { status: 200 }));
        const { FakeWs, sent } = fakeSocket((ws) => ws.message(subscribed));
        const before = vi.fn(async () => true);
        const after = vi.fn();
        const r = await runTiingoCheck(KEY, { fetch, WebSocket: FakeWs, now: SATURDAY, waitMs: 50, beforeRest: before, afterRest: after });
        expect(r.ok).toBe(true);
        expect(r.rest.status).toBe('pass');
        expect(r.rest.detail).toContain('dividends in range: 2026-12-04 0.6');
        expect(r.websocket).toMatchObject({ status: 'pass', code: 'closed', connected: true, subscribed: true, prices: 0, marketOpen: false });
        expect(r.requests).toBe(1);
        expect(before).toHaveBeenCalledOnce();
        expect(after).toHaveBeenCalledWith(true, undefined);
        expect(JSON.parse(sent[0])).toMatchObject({ eventName: 'subscribe', eventData: { thresholdLevel: 6, tickers: ['qqqi'] } });
        const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
        expect((init.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`);
        expect(JSON.stringify(r)).not.toContain(KEY);
        expect(r.keyTail).toBe('…9876');
    });

    it('reports prices during market hours', async () => {
        const fetch = vi.fn(async () => new Response(JSON.stringify(ROWS)));
        const { FakeWs } = fakeSocket((ws) => {
            ws.message(subscribed);
            for (let i = 0; i < 3; i++) ws.message({ messageType: 'A', data: ['Q', 'qqqi', 52.1 + i] });
        });
        const r = await runTiingoCheck(KEY, { fetch, WebSocket: FakeWs, now: WEDNESDAY_OPEN, waitMs: 1000 });
        expect(r.websocket).toMatchObject({ status: 'pass', prices: 3, marketOpen: true });
    });

    it('fails a silent stream during market hours and a rejected key, scrubbing the key from errors', async () => {
        const fetch = vi.fn(async () => new Response(`{"detail":"Invalid token ${KEY}"}`, { status: 401 }));
        const { FakeWs } = fakeSocket((ws) => ws.message({ messageType: 'E', response: { code: 401, message: `bad auth ${KEY}` } }));
        const after = vi.fn();
        const r = await runTiingoCheck(KEY, { fetch, WebSocket: FakeWs, now: WEDNESDAY_OPEN, waitMs: 50, afterRest: after });
        expect(r.ok).toBe(false);
        expect(r.rest).toMatchObject({ status: 'fail', code: 'invalid' });
        expect(after).toHaveBeenCalledWith(false, 'invalid');
        expect(r.websocket.status).toBe('fail');
        expect(JSON.stringify(r)).not.toContain(KEY);
        expect(r.rest.detail).toContain('[key]');
    });

    it('skips the REST call when the app budget is spent, and does nothing without a key', async () => {
        const fetch = vi.fn();
        const { FakeWs } = fakeSocket((ws) => ws.message(subscribed));
        const r = await runTiingoCheck(KEY, { fetch, WebSocket: FakeWs, now: SATURDAY, waitMs: 50, beforeRest: () => false });
        expect(r.rest).toMatchObject({ status: 'fail', code: 'budget' });
        expect(r.requests).toBe(0);
        expect(fetch).not.toHaveBeenCalled();
        const none = await runTiingoCheck('', { fetch, WebSocket: FakeWs, now: SATURDAY });
        expect(none.rest.code).toBe('no-key');
        expect(none.websocket.code).toBe('no-key');
        expect(scrub('', 'x')).toBe('x');
    });
});
