import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSeries } from '@/lib/chart/series';
import { checkTotalReturn, MAX_GAP_PP, totalReturnGain, splitAdjusted } from '@/lib/market/total-return-check.mjs';
import { clearMemoryDb, memoryDbUri, startMemoryDb, stopMemoryDb } from './helpers/memory-db';

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../scripts/check-total-return.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

type Bar = { symbol: string; date: string; open: number; high: number; low: number; close: number; adjClose: number; divCash: number; splitFactor: number };

/**
 * About 4 years of weekday bars with a 1% distribution on the first session of each month (the close drops by it,
 * plus the day's move), and adjClose built the usual way: before each ex-date, prices × (1 − div ÷ previous close).
 */
function syntheticBars(): Bar[] {
    const out: Bar[] = [];
    let close = 50;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    let month = '';
    for (let t = Date.parse('2022-12-01T12:00:00Z'); t <= Date.parse('2026-12-08T12:00:00Z'); t += 86_400_000) {
        const d = new Date(t);
        if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
        const date = d.toISOString().slice(0, 10);
        const first = out.length > 0 && date.slice(0, 7) !== month;
        month = date.slice(0, 7);
        const div = first ? Math.round(close * 0.01 * 10_000) / 10_000 : 0;
        close = Math.max(1, (close - div) * (1 + rand() * 0.02));
        out.push({ symbol: 'QQQI', date, open: close, high: close, low: close, close, adjClose: close, divCash: div, splitFactor: 1 });
    }
    let factor = 1;
    for (let i = out.length - 1; i >= 0; i--) {
        out[i].adjClose = out[i].close * factor;
        if (out[i].divCash > 0 && i > 0) factor *= 1 - out[i].divCash / out[i - 1].close;
    }
    return out;
}

describe('total return against adjClose (B138)', () => {
    it("matches R27's buildSeries pre-tax line", () => {
        const bars = syntheticBars();
        const series = buildSeries(bars, 0.3);
        const gain = series.at(-1)!.trPre / series[0].trPre - 1;
        expect(totalReturnGain(splitAdjusted(bars), bars[0].date)).toBeCloseTo(gain, 12);
    });

    it('agrees within 0.1 pp on good bars; one bad adjClose fails', () => {
        const bars = syntheticBars();
        const ok = checkTotalReturn(bars);
        expect(ok.rows.map((r) => [r.id, r.skipped])).toEqual([['1y', false], ['3y', false], ['all', false]]);
        for (const r of ok.rows) expect(Math.abs(r.gapPp!)).toBeLessThanOrEqual(MAX_GAP_PP);
        expect(ok.ok).toBe(true);
        bars.at(-1)!.adjClose *= 1.01;
        expect(checkTotalReturn(bars).ok).toBe(false);
    });

    it('a split changes neither side', () => {
        const bars = syntheticBars();
        // a 2-for-1 split in the middle: raw prices and distributions before it are twice as large
        const mid = Math.floor(bars.length / 2);
        bars[mid].splitFactor = 2;
        for (let i = 0; i < mid; i++) { bars[i].close *= 2; bars[i].divCash *= 2; }
        expect(checkTotalReturn(bars).ok).toBe(true);
    });
});

describe('scripts/check-total-return.mjs against a database (B138)', () => {
    beforeAll(startMemoryDb, 120_000);
    afterAll(stopMemoryDb);
    beforeEach(clearMemoryDb);

    const exec = async (symbol: string) => {
        try {
            const r = await run(process.execPath, [SCRIPT, symbol], { cwd: ROOT, env: { ...process.env, MONGODB_URI: memoryDbUri() } });
            return { code: 0, out: r.stdout };
        } catch (e) {
            const err = e as { code: number; stdout: string };
            return { code: err.code, out: err.stdout };
        }
    };

    it('exit 0 on good bars, 1 after breaking one adjClose, 1 with no bars', async () => {
        const bars = syntheticBars();
        const coll = mongoose.connection.db!.collection('market_daily_bars');
        await coll.insertMany(bars.map((b) => ({ ...b })));
        const good = await exec('QQQI');
        expect(good.out).toMatch(/PASS last 1 year/);
        expect(good.out).toMatch(/PASS last 3 years/);
        expect(good.out).toMatch(/PASS all stored/);
        expect(good.code).toBe(0);

        await coll.updateOne({ symbol: 'QQQI', date: bars.at(-1)!.date }, { $mul: { adjClose: 1.01 } });
        const bad = await exec('QQQI');
        expect(bad.out).toMatch(/FAIL/);
        expect(bad.code).toBe(1);

        const none = await exec('NOPE');
        expect(none.out).toMatch(/no stored bars/);
        expect(none.code).toBe(1);
    }, 30_000);
});
