import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// The runner imports these at the top; the pure parts under test never touch them
vi.mock('mongodb-memory-server-core', () => ({ MongoMemoryServer: {} }));
vi.mock('playwright', () => ({ chromium: {} }));

import { DEMO_SYMBOLS, demoData, sessionsBefore } from '../scripts/seed-demo';
import { PAGES, WIDTHS } from '../scripts/e2e-screens';
import { assessFreshness } from '@/lib/market/freshness';
import { isTradingDay } from '@/lib/nyse-calendar';

const now = new Date('2026-12-09T15:00:00Z'); // Wednesday, 10:00 in New York, before the close

describe('demo data (R24)', () => {
    const d = demoData('user-1', now);

    it('stores bars up to the last finished session, so the order card is not stale', () => {
        const sessions = sessionsBefore('2026-12-09');
        expect(sessions.every((s) => isTradingDay(s) && s < '2026-12-09')).toBe(true);
        for (const symbol of DEMO_SYMBOLS) {
            const last = d.bars.filter((b) => b.symbol === symbol).at(-1)!;
            expect(last.date).toBe('2026-12-08');
            expect(assessFreshness(last.date, now).stale).toBe(false);
        }
        expect(d.bars.every((b) => b.low <= Math.min(b.open, b.close) && b.high >= Math.max(b.open, b.close) && b.close > 0)).toBe(true);
    });

    it('two months of Schwab deposits and weekly QQQI buys, money in integer cents, all for the one user', () => {
        expect(d.cashFlows.filter((c) => c.type === 'deposit').map((c) => c.postedDate)).toEqual(['2026-10-08', '2026-11-08']);
        expect(d.fills.length).toBeGreaterThanOrEqual(8);
        expect(new Set(d.fills.map((f) => f.sourceRef)).size).toBe(d.fills.length);
        for (const row of [...d.fills, ...d.cashFlows]) {
            expect(Number.isInteger(row.amountCents)).toBe(true);
            expect(row.userId).toBe('user-1');
            expect(row.account).toBe('schwab');
        }
        expect(d.fills.every((f) => f.amountCents === -Math.round(f.qty * f.price * 100))).toBe(true);
    });

    it('QQQI 100% policy, funding day 8, an IBKR snapshot and starred symbols with notes', () => {
        expect(d.policy[0].settings.etfTargets).toEqual([{ symbol: 'QQQI', weight: 10_000 }]);
        expect(d.prefs[0].fundingSchedule).toEqual([{ from: '2026-12', day: 8 }]);
        expect(d.statements[0]).toMatchObject({ account: 'ibkr', source: 'ibkr_flex' });
        expect(d.watchlist.some((w) => w.note)).toBe(true);
    });

    it('needs no key: nothing in the seed reads one', () => {
        expect(readFileSync('scripts/seed-demo.ts', 'utf8')).not.toMatch(/API_KEY|TIINGO|FINNHUB/);
    });
});

describe('screenshot runner (R24, B64)', () => {
    it('takes six pages at three widths: 18 screenshots', () => {
        expect(PAGES.map((p) => p.path)).toEqual(['/dashboard', '/plan', '/ledger', '/performance', '/watchlist', '/profile']);
        expect(WIDTHS).toEqual([375, 1280, 1440]);
        expect(PAGES.length * WIDTHS.length).toBe(18);
    });

    it('unsets every provider key and answers every other host empty', () => {
        const src = readFileSync('scripts/e2e-screens.ts', 'utf8');
        for (const k of ['FINNHUB_API_KEY', 'TIINGO_API_KEY', 'ALPHA_VANTAGE_API_KEY']) expect(src).toContain(`'${k}'`);
        expect(src).toMatch(/route\(\(url\) => url\.origin !== BASE/);
        expect(readFileSync('.gitignore', 'utf8')).toMatch(/^\/screens\/$/m);
    });
});
