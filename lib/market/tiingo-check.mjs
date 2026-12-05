// Tiingo key check (R2, R13), shared by scripts/check-tiingo.mjs and Profile → API keys → Tiingo → "Test connection".
// Plain JavaScript (no build step) so the script runs in the production image with `node`; the app imports it too.
//
// Three checks; the key never appears in any result (only its last 4 characters, and scrub() removes it from errors):
//   1. rest      /tiingo/daily/QQQI/prices for the last 30 days; every row has divCash, adjClose, splitFactor, ...
//   2. websocket wss://api.tiingo.com/iex, subscribe QQQI at thresholdLevel 6, wait up to waitMs for a price.
//                Outside market hours no price is expected: "connected, subscribed, market closed" still passes,
//                and the check stops a few seconds after the subscription is confirmed instead of waiting it out.
//   3. requests  REST calls this run made (the WebSocket is one connection, not counted against the hourly quota).

export const TIINGO_REST = 'https://api.tiingo.com';
export const TIINGO_WS = 'wss://api.tiingo.com/iex';
export const CHECK_SYMBOL = 'QQQI';
export const CHECK_WAIT_MS = 60_000;
const FIELDS = ['divCash', 'adjClose', 'splitFactor', 'close', 'low', 'open'];

/** @param {string} key */
export const keyTail = (key) => (key ? `…${key.slice(-4)}` : '(none)');

/** @param {string} key @param {unknown} text */
export const scrub = (key, text) => (key ? String(text).split(key).join('[key]') : String(text));

/** Regular session in New York, weekdays 09:30–16:00 (holidays not modelled). @param {Date} now */
export function usMarketOpen(now) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
        .formatToParts(now).map((x) => [x.type, x.value]));
    const m = Number(p.hour) * 60 + Number(p.minute);
    return !['Sat', 'Sun'].includes(p.weekday) && m >= 570 && m < 960;
}

/**
 * @typedef {{ status: 'pass' | 'fail', detail: string, code?: string }} CheckLine
 * @typedef {{ rest: CheckLine, websocket: CheckLine & { connected: boolean, subscribed: boolean, prices: number, marketOpen: boolean },
 *             requests: number, ok: boolean, keyTail: string, at: string }} TiingoCheckResult
 * @typedef {{ fetch?: typeof fetch, WebSocket?: any, now?: () => Date, waitMs?: number,
 *             beforeRest?: () => Promise<boolean> | boolean, afterRest?: (ok: boolean, error?: string) => void }} CheckOptions
 */

/**
 * Run the three checks with `key`. `beforeRest` may refuse the REST call (the app's request budget);
 * `afterRest` is told how it went (the app records it in provider_events).
 * @param {string} key @param {CheckOptions} [opts] @returns {Promise<TiingoCheckResult>}
 */
export async function runTiingoCheck(key, opts = {}) {
    const doFetch = opts.fetch ?? globalThis.fetch;
    const WS = opts.WebSocket ?? globalThis.WebSocket;
    const now = opts.now ?? (() => new Date());
    const waitMs = opts.waitMs ?? CHECK_WAIT_MS;
    const clean = (t) => scrub(key, t);
    let requests = 0;

    /** @type {CheckLine} */
    let rest;
    if (!key) {
        rest = { status: 'fail', code: 'no-key', detail: 'no key' };
    } else if (opts.beforeRest && !(await opts.beforeRest())) {
        rest = { status: 'fail', code: 'budget', detail: 'skipped: the app has used its Tiingo request budget for this hour or day' };
    } else {
        const start = new Date(now().getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
        const url = `${TIINGO_REST}/tiingo/daily/${CHECK_SYMBOL.toLowerCase()}/prices?startDate=${start}`;
        try {
            requests++;
            const res = await doFetch(url, { headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000) });
            const body = await res.text();
            if (!res.ok) {
                rest = { status: 'fail', code: res.status === 401 || res.status === 403 ? 'invalid' : res.status === 429 ? 'quota' : 'http', detail: clean(`HTTP ${res.status}: ${body.slice(0, 200)}`) };
            } else {
                const rows = JSON.parse(body);
                const ok = Array.isArray(rows) && rows.length > 0;
                const missing = ok ? FIELDS.filter((f) => rows.some((r) => !(f in r))) : FIELDS;
                if (!ok) rest = { status: 'fail', code: 'no-data', detail: 'no rows' };
                else if (missing.length) rest = { status: 'fail', code: 'fields', detail: `${rows.length} rows, missing fields: ${missing.join(', ')}` };
                else {
                    const last = rows.at(-1);
                    const divs = rows.filter((r) => r.divCash > 0).map((r) => `${String(r.date).slice(0, 10)} ${r.divCash}`);
                    rest = { status: 'pass', detail: `${rows.length} rows ${String(rows[0].date).slice(0, 10)}..${String(last.date).slice(0, 10)}; last close ${last.close}, adjClose ${last.adjClose}, splitFactor ${last.splitFactor}; dividends in range: ${divs.join(', ') || 'none'}` };
                }
            }
        } catch (e) {
            rest = { status: 'fail', code: 'unreachable', detail: clean(e instanceof Error ? e.message : e) };
        }
        opts.afterRest?.(rest.status === 'pass', rest.code);
    }

    const marketOpen = usMarketOpen(now());
    const CLOSED_GRACE_MS = 3_000;
    const state = { connected: false, subscribed: false, prices: 0, first: null, error: /** @type {string | null} */ (null) };
    if (key && WS) {
        await new Promise((resolve) => {
            let ws;
            let finished = false;
            const done = () => {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                try { ws?.close(); } catch { /* already closed */ }
                resolve(undefined);
            };
            const timer = setTimeout(done, waitMs);
            try {
                ws = new WS(TIINGO_WS);
            } catch (e) {
                state.error = e instanceof Error ? e.message : String(e);
                return done();
            }
            ws.addEventListener('open', () => {
                state.connected = true;
                ws.send(JSON.stringify({ eventName: 'subscribe', authorization: key, eventData: { thresholdLevel: 6, tickers: [CHECK_SYMBOL.toLowerCase()] } }));
            });
            ws.addEventListener('message', (ev) => {
                let msg;
                try { msg = JSON.parse(String(ev.data)); } catch { return; }
                const code = msg?.response?.code;
                if (msg.messageType === 'E' || (typeof code === 'number' && code >= 400)) {
                    state.error = `${code ?? ''} ${msg?.response?.message ?? 'error'}`.trim();
                    return done();
                }
                if (msg.messageType === 'I' && msg.data?.subscriptionId !== undefined && !state.subscribed) {
                    state.subscribed = true;
                    if (!marketOpen) setTimeout(done, Math.min(CLOSED_GRACE_MS, waitMs));
                }
                if (msg.messageType === 'A' && Array.isArray(msg.data)) {
                    state.prices++;
                    state.first ??= msg.data;
                    if (state.prices >= 3) done();
                }
            });
            ws.addEventListener('error', (ev) => { state.error = ev?.message ?? 'socket error'; });
            ws.addEventListener('close', () => done());
        });
    } else if (key) {
        state.error = 'WebSocket is not available in this runtime';
    }
    const summary = `connected ${state.connected ? 'yes' : 'no'}, subscribed ${state.subscribed ? 'yes' : 'no'}, prices in ${Math.round(waitMs / 1000)}s: ${state.prices}`;
    /** @type {CheckLine} */
    let websocket;
    if (!key) websocket = { status: 'fail', code: 'no-key', detail: 'no key' };
    else if (state.error || !state.connected || !state.subscribed) websocket = { status: 'fail', code: 'stream', detail: clean(`${summary}${state.error ? `; error ${state.error}` : ''}`) };
    else if (state.prices > 0) websocket = { status: 'pass', detail: clean(`${summary}; first ${JSON.stringify(state.first)}`) };
    else if (!marketOpen) websocket = { status: 'pass', code: 'closed', detail: `${summary} (market closed in New York, so no prices is expected)` };
    else websocket = { status: 'fail', code: 'silent', detail: `${summary} during market hours` };

    return {
        rest,
        websocket: { ...websocket, connected: state.connected, subscribed: state.subscribed, prices: state.prices, marketOpen },
        requests,
        ok: rest.status === 'pass' && websocket.status === 'pass',
        keyTail: keyTail(key),
        at: now().toISOString(),
    };
}
