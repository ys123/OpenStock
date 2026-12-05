#!/usr/bin/env node
// Tiingo key check (R2). Run where the key lives (the router's app container):
//
//   docker exec openstock node scripts/check-tiingo.mjs              # key from TIINGO_API_KEY in the container
//   node scripts/check-tiingo.mjs --key-file /path/to/file           # or a file holding only the key
//
// Three checks, printed as PASS / FAIL / INFO lines, with the key never printed (only its last 4 characters):
//   1. REST: /tiingo/daily/QQQI/prices for the last 30 days; every row has divCash, adjClose and splitFactor.
//   2. WebSocket: wss://api.tiingo.com/iex, subscribe QQQI at thresholdLevel 6, wait up to 60 s for a price.
//      Outside market hours zero prices is expected; it still reports "connected, subscribed".
//   3. Requests this run used (REST calls; the WebSocket is one connection, not counted against the hourly quota).
// Exit code 0 when every check passed (or the stream was quiet outside market hours), 1 otherwise.
// Uses only Node 22 built-ins (fetch, WebSocket); no dependencies.

import { readFileSync } from 'node:fs';

const REST = 'https://api.tiingo.com';
const WS = 'wss://api.tiingo.com/iex';
const SYMBOL = 'QQQI';
const WAIT_MS = 60_000;

const args = process.argv.slice(2);
const fileIdx = args.indexOf('--key-file');
const key = (fileIdx >= 0 ? readFileSync(args[fileIdx + 1], 'utf8') : process.env.TIINGO_API_KEY ?? '').trim();
const tail = key ? `…${key.slice(-4)}` : '(none)';
const scrub = (text) => (key ? String(text).split(key).join('[key]') : String(text));
const line = (status, what, detail = '') => console.log(`${status.padEnd(4)} ${what}${detail ? ` — ${scrub(detail)}` : ''}`);

let restCalls = 0;
let failed = false;

console.log(`Tiingo check ${new Date().toISOString()} · key ${tail} · Node ${process.version}`);
if (!key) {
    line('FAIL', 'no key', 'set TIINGO_API_KEY or pass --key-file');
    process.exit(1);
}

// 1. Daily prices
{
    const start = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const url = `${REST}/tiingo/daily/${SYMBOL.toLowerCase()}/prices?startDate=${start}`;
    try {
        restCalls++;
        const res = await fetch(url, { headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' } });
        const body = await res.text();
        if (!res.ok) {
            failed = true;
            line('FAIL', `REST daily ${SYMBOL}`, `HTTP ${res.status}: ${body.slice(0, 200)}`);
        } else {
            const rows = JSON.parse(body);
            const fields = ['divCash', 'adjClose', 'splitFactor', 'close', 'low', 'open'];
            const missing = Array.isArray(rows) && rows.length ? fields.filter((f) => rows.some((r) => !(f in r))) : fields;
            const last = Array.isArray(rows) ? rows.at(-1) : null;
            const divs = Array.isArray(rows) ? rows.filter((r) => r.divCash > 0).map((r) => `${r.date.slice(0, 10)} ${r.divCash}`) : [];
            if (!Array.isArray(rows) || !rows.length) { failed = true; line('FAIL', `REST daily ${SYMBOL}`, 'no rows'); }
            else if (missing.length) { failed = true; line('FAIL', `REST daily ${SYMBOL}`, `${rows.length} rows, missing fields: ${missing.join(', ')}`); }
            else line('PASS', `REST daily ${SYMBOL}`, `${rows.length} rows ${rows[0].date.slice(0, 10)}..${last.date.slice(0, 10)}; last close ${last.close}, adjClose ${last.adjClose}, splitFactor ${last.splitFactor}; dividends in range: ${divs.join(', ') || 'none'}`);
        }
    } catch (e) {
        failed = true;
        line('FAIL', `REST daily ${SYMBOL}`, e instanceof Error ? e.message : e);
    }
}

// 2. IEX WebSocket
{
    const marketOpen = (() => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
            .formatToParts(new Date()).map((x) => [x.type, x.value]));
        const m = Number(p.hour) * 60 + Number(p.minute);
        return !['Sat', 'Sun'].includes(p.weekday) && m >= 570 && m < 960; // holidays not modelled here
    })();
    const result = await new Promise((resolve) => {
        const state = { connected: false, subscribed: false, prices: 0, first: null, error: null };
        let ws;
        const done = () => { try { ws?.close(); } catch { /* already closed */ } resolve(state); };
        const timer = setTimeout(done, WAIT_MS);
        try {
            ws = new WebSocket(WS);
        } catch (e) {
            state.error = e instanceof Error ? e.message : String(e);
            clearTimeout(timer);
            return resolve(state);
        }
        ws.addEventListener('open', () => {
            state.connected = true;
            ws.send(JSON.stringify({ eventName: 'subscribe', authorization: key, eventData: { thresholdLevel: 6, tickers: [SYMBOL.toLowerCase()] } }));
        });
        ws.addEventListener('message', (ev) => {
            let msg;
            try { msg = JSON.parse(String(ev.data)); } catch { return; }
            const code = msg?.response?.code;
            if (msg.messageType === 'E' || (typeof code === 'number' && code >= 400)) {
                state.error = `${code ?? ''} ${msg?.response?.message ?? 'error'}`.trim();
                clearTimeout(timer);
                return done();
            }
            if (msg.messageType === 'I' && msg.data?.subscriptionId !== undefined) state.subscribed = true;
            if (msg.messageType === 'A' && Array.isArray(msg.data)) {
                state.prices++;
                state.first ??= msg.data;
                if (state.prices >= 3) { clearTimeout(timer); done(); }
            }
        });
        ws.addEventListener('error', (ev) => { state.error = ev?.message ?? 'socket error'; });
        ws.addEventListener('close', () => { clearTimeout(timer); resolve(state); });
    });
    const status = `connected ${result.connected ? 'yes' : 'no'}, subscribed ${result.subscribed ? 'yes' : 'no'}, prices in ${WAIT_MS / 1000}s: ${result.prices}`;
    if (result.error || !result.connected || !result.subscribed) {
        failed = true;
        line('FAIL', `WebSocket ${SYMBOL} thresholdLevel 6`, `${status}${result.error ? `; error ${result.error}` : ''}`);
    } else if (result.prices > 0) {
        line('PASS', `WebSocket ${SYMBOL} thresholdLevel 6`, `${status}; first ${JSON.stringify(result.first)}`);
    } else if (!marketOpen) {
        line('PASS', `WebSocket ${SYMBOL} thresholdLevel 6`, `${status} (market closed in New York, so no prices is expected; run again 09:30-16:00 ET to see one)`);
    } else {
        failed = true;
        line('FAIL', `WebSocket ${SYMBOL} thresholdLevel 6`, `${status} during market hours`);
    }
}

// 3. Requests used
line('INFO', 'requests this run', `${restCalls} REST call(s) (free plan: 50/hour, 1000/day; the app keeps itself to 40/hour, 200/day) + 1 WebSocket connection`);
process.exit(failed ? 1 : 0);
