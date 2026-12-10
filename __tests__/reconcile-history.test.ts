import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFlexXml } from '@/lib/ibkr/parse';
import { markGaps, MARK_GAP, reconcileHistory, reconciledThisMonth, HISTORY_ROWS, type StatementRecord } from '@/lib/ledger/reconcile-history';

type Entry = Parameters<typeof reconcileHistory>[1][number];
const fill = (date: string, symbol: string, qty: number, amountCents: number): Entry => ({ kind: 'fill', effectiveDate: date, symbol, qty, amountCents, sourceRef: `f:${date}:${symbol}:${qty}` });
const deposit = (date: string, amountCents: number): Entry => ({ kind: 'cash_flow', effectiveDate: date, amountCents, sourceRef: `d:${date}` });
const stmt = (asOf: string, positions: Record<string, number>, cashCents: number, marks: Record<string, number> = {}): StatementRecord =>
    ({ asOf, createdAt: `${asOf}T22:00:00.000Z`, positions, cashCents, marks });

describe('statement price against the stored close (B136)', () => {
    it('0.2% above the close is flagged, 0.05% is not', () => {
        const close = (s: string) => ({ QQQI: 50, VOO: 500 } as Record<string, number>)[s] ?? null;
        const gaps = markGaps({ QQQI: 50 * 1.002, VOO: 500 * 1.0005 }, close);
        expect(gaps.map((g) => g.symbol)).toEqual(['QQQI']);
        expect(gaps[0].diffPct).toBeCloseTo(0.2, 9);
        expect(MARK_GAP).toBe(0.001);
        // below the close the same way; no close: not judged
        expect(markGaps({ QQQI: 50 * 0.998, XYZ: 10 }, close).map((g) => [g.symbol, +g.diffPct.toFixed(4)])).toEqual([['QQQI', -0.2]]);
    });

    it('IBKR Flex Open Positions carry markPrice through the parser', () => {
        const r = parseFlexXml(readFileSync(join(__dirname, 'fixtures/ibkr-flex.xml'), 'utf8'));
        if (!r.ok || !r.statement) throw new Error('no statement');
        expect(r.statement.marks).toEqual({ AAPL: 192, VOO: 501 });
    });
});

describe('reconciliation list (B137)', () => {
    const entries = [
        deposit('2026-10-01', 100_000), fill('2026-10-02', 'QQQI', 10, -50_000),
        deposit('2026-11-01', 100_000), fill('2026-11-03', 'QQQI', 10, -51_000),
        deposit('2026-12-01', 100_000), fill('2026-12-02', 'QQQI', 10, -52_000),
    ];
    it('three statements give three rows, newest first, each against the ledger as of its date', () => {
        const rows = reconcileHistory([
            stmt('2026-10-31', { QQQI: 10 }, 50_000),          // matches
            stmt('2026-11-30', { QQQI: 20 }, 99_000 - 250),      // cash $2.50 short in the statement
            stmt('2026-12-31', { QQQI: 31 }, 147_000),           // one share more at the broker
        ], entries);
        expect(rows.map((r) => [r.asOf, r.sharesOk, r.cashDiffCents, r.ok])).toEqual([
            ['2026-12-31', false, 0, false],
            ['2026-11-30', true, 250, false],
            ['2026-10-31', true, 0, true],
        ]);
    });
    it('at most 12 rows', () => {
        const many = Array.from({ length: 15 }, (_, i) => stmt(`2026-0${1 + (i % 9)}-${String(10 + i).padStart(2, '0')}`, {}, 0));
        expect(reconcileHistory(many, [])).toHaveLength(HISTORY_ROWS);
    });
    it('"not reconciled this month" until a statement or an import lands in it', () => {
        expect(reconciledThisMonth(['2026-11-30', '2026-11-30T22:00:00.000Z'], '2026-12-10')).toBe(false);
        expect(reconciledThisMonth(['2026-11-30', '2026-12-02T01:00:00.000Z'], '2026-12-10')).toBe(true);
        expect(reconciledThisMonth([], '2026-12-10')).toBe(false);
    });
});
