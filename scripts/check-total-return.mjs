#!/usr/bin/env node
// Total return check against real data (R41, gate 2.6). On the router:
//
//   docker exec openstock node scripts/check-total-return.mjs QQQI
//
// Reads the stored daily bars (market_daily_bars) of one symbol from MONGODB_URI, read only, and compares R27's
// pre-tax total return with Tiingo's adjClose over the last year, the last three years and everything stored. Never
// calls Tiingo. Exit code 0 when every window is within 0.1 percentage points, 1 otherwise (or on no data).

import { MongoClient } from 'mongodb';
import { checkTotalReturn, formatCheck } from '../lib/market/total-return-check.mjs';

const symbol = String(process.argv[2] ?? '').trim().toUpperCase();
if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) {
    console.error('usage: node scripts/check-total-return.mjs <SYMBOL>   (for example QQQI)');
    process.exit(2);
}
const uri = process.env.MONGODB_URI;
if (!uri) {
    console.error('FAIL no MONGODB_URI in this environment');
    process.exit(1);
}

const client = new MongoClient(uri, { readPreference: 'secondaryPreferred', serverSelectionTimeoutMS: 10_000 });
let code = 1;
try {
    await client.connect();
    const bars = await client.db().collection('market_daily_bars')
        .find({ symbol }, { projection: { _id: 0, date: 1, close: 1, adjClose: 1, divCash: 1, splitFactor: 1 } })
        .sort({ date: 1 }).toArray();
    if (!bars.length) {
        console.log(`FAIL no stored bars for ${symbol}: open its stock page once, or wait for the daily bars sync`);
    } else {
        const result = checkTotalReturn(bars);
        for (const line of formatCheck(symbol, result)) console.log(line);
        code = result.ok ? 0 : 1;
    }
} catch (e) {
    // the error message only, never the connection string
    console.log(`FAIL ${e instanceof Error ? e.message.replace(uri, '<MONGODB_URI>') : 'database error'}`);
} finally {
    await client.close().catch(() => {});
}
process.exit(code);
