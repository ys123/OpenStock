#!/usr/bin/env node
// Tiingo key check (R2, R13). The checks live in lib/market/tiingo-check.mjs and are the same ones behind
// Profile → API keys → Tiingo → "Test connection", which uses the key the app actually uses (the one saved in Profile,
// encrypted in MongoDB, else TIINGO_API_KEY). This script only sees a key you hand it:
//
//   docker exec -e TIINGO_API_KEY=... openstock node scripts/check-tiingo.mjs
//   node scripts/check-tiingo.mjs --key-file /path/to/file           # a file holding only the key
//
// Prints PASS / FAIL / INFO lines, never the key (only its last 4 characters). Exit code 0 when both checks passed.

import { readFileSync } from 'node:fs';
import { CHECK_SYMBOL, CHECK_WAIT_MS, keyTail, runTiingoCheck, scrub } from '../lib/market/tiingo-check.mjs';

const args = process.argv.slice(2);
const fileIdx = args.indexOf('--key-file');
const key = (fileIdx >= 0 ? readFileSync(args[fileIdx + 1], 'utf8') : process.env.TIINGO_API_KEY ?? '').trim();
const line = (status, what, detail = '') => console.log(`${status.padEnd(4)} ${what}${detail ? ` — ${scrub(key, detail)}` : ''}`);

console.log(`Tiingo check ${new Date().toISOString()} · key ${keyTail(key)} · Node ${process.version}`);
if (!key) {
    line('FAIL', 'no key', "the app's key is saved in Profile (encrypted), not in this container's environment: open Profile → API keys → Tiingo and press \"Test connection\", or pass one for this run with  docker exec -e TIINGO_API_KEY=... openstock node scripts/check-tiingo.mjs");
    process.exit(1);
}

const r = await runTiingoCheck(key, { waitMs: CHECK_WAIT_MS });
line(r.rest.status.toUpperCase(), `REST daily ${CHECK_SYMBOL}`, r.rest.detail);
line(r.websocket.status.toUpperCase(), `WebSocket ${CHECK_SYMBOL} thresholdLevel 6`, r.websocket.detail);
line('INFO', 'requests this run', `${r.requests} REST call(s) (free plan: 50/hour, 1000/day; the app keeps itself to 40/hour, 200/day) + 1 WebSocket connection`);
process.exit(r.ok ? 0 : 1);
