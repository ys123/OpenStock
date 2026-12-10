import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/dynamic', () => ({ default: () => () => <div data-chart-canvas /> }));

import DecisionChart from '@/components/chart/DecisionChart';
import ChartBoundary from '@/components/chart/ChartBoundary';
import { decisionSpec, type DecisionInput, type DecisionLabels } from '@/lib/chart/spec';
import { buildSeries, volatilityBand, type SeriesBar } from '@/lib/chart/series';
import { limitsFor, parseCardLimits } from '@/lib/chart/card-limits';
import { orderFor, stockOrderLimit } from '@/lib/order-calc';
import { addDays, isTradingDay } from '@/lib/nyse-calendar';
import type { ChartData } from '@/lib/chart/store';

// R28 (B80-B85): the decision chart replaces the TradingView embed

const zh = JSON.parse(readFileSync('messages/zh.json', 'utf8'));
const en = JSON.parse(readFileSync('messages/en.json', 'utf8'));
const render = (node: React.ReactNode) => renderToString(<NextIntlClientProvider locale="zh" messages={zh} timeZone="UTC">{node}</NextIntlClientProvider>);

function sessions(from: string, n: number): string[] {
    const out: string[] = [];
    for (let d = from; out.length < n; d = addDays(d, 1)) if (isTradingDay(d)) out.push(d);
    return out;
}
// Two years of a QQQI-like fund: flat-ish price, a monthly distribution on the third session of each month
const days = sessions('2024-12-02', 504);
const bars: SeriesBar[] = days.map((d, i) => ({ date: d, open: 50, high: 50.5, low: 49.5, close: 50 + Math.sin(i / 20), divCash: i > 0 && days[i - 1].slice(0, 7) !== d.slice(0, 7) ? 0.6 : 0, splitFactor: 1 }));
const points = buildSeries(bars, 0.3);
const fills = [{ date: days[300], qty: 10, price: 50.1, account: 'schwab' }, { date: days[305], qty: 12, price: 49.8, account: 'schwab' }, { date: days[480], qty: 5, price: 50.4, account: 'ibkr' }];
const input: DecisionInput = {
    points, withholding: 0.3, fills, avgCost: 50.0,
    dividends: bars.filter((b) => b.divCash > 0).map((b) => ({ date: b.date, amount: b.divCash })),
    splits: [], events: [{ date: days[400], type: 'index_add' }], earnings: [], band: volatilityBand(bars),
};
const labels: DecisionLabels = {
    trPost: '税后', trPre: '税前', price: '价格', avgCost: '成本', limit: (i, n) => `限价 ${i}/${n}`,
    buy: (n) => `${n} 笔买入`, dividend: '除息', split: (r) => `拆股 ${r}`, event: (t) => t, earnings: '财报',
};

describe('default view (B81)', () => {
    const spec = decisionSpec(input, { range: 'held', basis: 'post', limits: [], labels });
    it('weekly, since held: three months before the first buy', () => {
        expect(spec.interval).toBe('week');
        expect(spec.lines[0].data[0].time >= addDays(fills[0].date, -91)).toBe(true);
        expect(spec.lines[0].data[0].time <= addDays(fills[0].date, -84)).toBe(true);
    });
    it('after-tax total return as the main line, price as the thin one, starting together', () => {
        expect(spec.lines.map((l) => [l.kind, l.main])).toEqual([['trPost', true], ['price', false]]);
        expect(spec.lines[0].data[0].value).toBeCloseTo(spec.lines[1].data[0].value, 10);
        expect(spec.lines[0].data.at(-1)!.value).toBeGreaterThan(spec.lines[1].data.at(-1)!.value);
    });
    it('cost line, buy points at their price, ex-date ticks and the confirmed event', () => {
        expect(spec.priceLines).toEqual([{ kind: 'avgCost', price: 50, label: '成本' }]);
        const buys = spec.markers.filter((m) => m.kind === 'buy');
        expect(buys).toHaveLength(3);
        expect(buys.every((b) => b.price && b.price > 49 && b.price < 51)).toBe(true);
        expect(spec.markers.filter((m) => m.kind === 'dividend').length).toBeGreaterThan(5);
        expect(spec.markers.some((m) => m.kind === 'event')).toBe(true);
        // every marker sits on a point of the line
        const times = new Set(spec.lines[0].data.map((p) => p.time));
        expect(spec.markers.every((m) => times.has(m.time))).toBe(true);
    });
    it('before tax on request; 1Y, 5Y and all windows; log scale only past three years', () => {
        expect(decisionSpec(input, { range: 'held', basis: 'pre', limits: [], labels }).lines[0].kind).toBe('trPre');
        expect(decisionSpec(input, { range: '1y', basis: 'post', limits: [], labels }).lines[0].data.length).toBeLessThan(55);
        expect(decisionSpec(input, { range: 'all', basis: 'post', limits: [], labels }).logScale).toBe(false);
        const long = buildSeries(sessions('2018-01-02', 1800).map((d) => ({ date: d, open: 1, high: 1, low: 1, close: 1, divCash: 0, splitFactor: 1 })), 0.3);
        expect(decisionSpec({ ...input, points: long, fills: [] }, { range: 'all', basis: 'post', limits: [], labels }).logScale).toBe(true);
    });
    it('without buys: five years back, no cost line', () => {
        const s = decisionSpec({ ...input, fills: [], avgCost: null }, { range: 'held', basis: 'post', limits: [], labels });
        expect(s.priceLines).toEqual([]);
        expect(s.markers.some((m) => m.kind === 'buy')).toBe(false);
    });
    it('renders the legend, the range note, since-held and the source line', () => {
        const data: ChartData = {
            symbol: 'QQQI', isFund: true, ...input, events: [{ date: days[400], type: 'index_add', quote: 'q', url: 'https://www.sec.gov/x' }], keptCount: 11, heldQty: 27, distributionsNetCents: 4200, withholdingCheck: { actual: 0.15, payments: 6 },
            source: 'tiingo', lastDate: days.at(-1)!, fetchedAt: '2026-12-08T22:00:00Z', stale: false,
        };
        const html = render(<DecisionChart data={data} stockLimit={null} rates={null} />);
        // B155: with ledger payments the legend says how many were taken as actually received
        expect(html).toContain('税后总回报：持有期间 11 笔按账本实际到账，其余按预扣率 30% 假设');
        expect(html).toContain('（11 笔按账本实际到账，其余按 30% 预扣）');
        expect(render(<DecisionChart data={{ ...data, keptCount: 0 }} stockLimit={null} rates={null} />)).toContain('税后总回报（分配按 30% 预扣后再投资）');
        expect(html).toContain('平均成本 $50.00');
        expect(html).toContain('data-band');
        expect(html).toContain('不是预测');
        expect(html).toContain('data-held');
        expect(html).toContain('$42.00');
        expect(html).toContain('实际预扣约 15%');
        expect(html).toContain(`Tiingo 日线 · 截至 ${days.at(-1)} 收盘`);
        expect(html).not.toContain('data-limit');
    });
});

describe("this week's limit (B82)", () => {
    it('a stock: the chart line is the order card number from the same function', () => {
        const ref = { closeCents: 12_345, markup: 0.021, stale: false };
        const card = orderFor(25_000, ref.closeCents, 'amt', ref.markup);
        expect(card.ok && stockOrderLimit(25_000, ref)).toBe(card.ok && card.L);
        expect(stockOrderLimit(25_000, { ...ref, stale: true })).toBeNull();
        const spec = decisionSpec(input, { range: 'held', basis: 'post', limits: [stockOrderLimit(25_000, ref)! / 100], labels });
        expect(spec.priceLines.find((p) => p.kind === 'limit')?.price).toBe(card.ok ? card.L / 100 : NaN);
    });
    it('an ETF: the order card limits as it left them, every ladder leg; none when stale or for another symbol', () => {
        const stored = parseCardLimits({ symbol: 'QQQI', buyDate: '2026-12-10', computedOn: '2026-12-09', limits: [5021, 4971, 4921] });
        expect(limitsFor(stored, 'QQQI', '2026-12-09')).toEqual([50.21, 49.71, 49.21]);
        expect(limitsFor(stored, 'QQQ', '2026-12-09')).toEqual([]);
        expect(limitsFor(stored, 'QQQI', '2026-12-11')).toEqual([]); // buy day passed
        expect(limitsFor({ ...stored!, computedOn: '2026-12-08' }, 'QQQI', '2026-12-09')).toEqual([]); // yesterday's close
        expect(parseCardLimits({ symbol: 'X', buyDate: 'x', computedOn: 'x', limits: [1.5] })).toBeNull();
        const spec = decisionSpec(input, { range: 'held', basis: 'post', limits: [50.21, 49.71, 49.21], labels });
        expect(spec.priceLines.filter((p) => p.kind === 'limit').map((p) => [p.price, p.label])).toEqual([[50.21, '限价 1/3'], [49.71, '限价 2/3'], [49.21, '限价 3/3']]);
    });
    it('no card, no line', () => {
        expect(decisionSpec(input, { range: 'held', basis: 'post', limits: [], labels }).priceLines.some((p) => p.kind === 'limit')).toBe(false);
    });
    it('the card publishes its own result; the chart never works a limit out', () => {
        expect(readFileSync('components/calculator/Calculator.tsx', 'utf8')).toContain('publishCardLimits');
        const chart = readFileSync('components/chart/DecisionChart.tsx', 'utf8');
        expect(chart).not.toMatch(/orderFor|ladderFor|capOf|markup/);
    });
});

describe('the range is not a forecast (B83)', () => {
    it('says so, and no chart copy speaks of targets or expectations', () => {
        expect(zh.Chart.band).toContain('不是预测');
        expect(zh.Chart.bandEstimated).toContain('不是预测');
        expect(en.Chart.band).toContain('not a forecast');
        expect(JSON.stringify(zh.Chart)).not.toMatch(/目标价|预计|预期/);
        expect(JSON.stringify(en.Chart)).not.toMatch(/price target|expected|will reach/i);
    });
});

describe('no outside chart (B80, B84, B85)', () => {
    it('no TradingView embed is left: only the library attribution', () => {
        const hits = execSync('grep -rni "tradingview" app components lib hooks scripts messages middleware.ts || true', { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
        // the library credit (Profile), and the screenshot script's check that no page asks tradingview.com for anything
        expect(hits.every((h) => h.startsWith('components/chart/PriceChart.tsx') || h.startsWith('scripts/e2e-screens.ts') || h.startsWith('app/(root)/profile/page.tsx'))).toBe(true);
        // no logo on the chart (user's request); the NOTICE and the link sit at the bottom of Profile instead
        expect(readFileSync('components/chart/PriceChart.tsx', 'utf8')).toContain('attributionLogo: false');
        const profile = readFileSync('app/(root)/profile/page.tsx', 'utf8');
        expect(profile).toContain('href="https://www.tradingview.com/"');
        expect(profile).toContain('TradingView Lightweight Charts™');
        expect(profile).toContain('Copyright (с) 2025 TradingView, Inc.');
        expect(readFileSync('THIRD_PARTY_NOTICES', 'utf8')).toContain('TradingView Lightweight Charts');
    });
    it('a symbol without bars gets the empty state, not an outside chart', () => {
        const page = readFileSync('app/(root)/stocks/[symbol]/page.tsx', 'utf8');
        expect(page).toContain('data-chart="empty"');
        expect(page).not.toMatch(/<script|iframe|s3\./);
        expect(zh.Chart.noBarsBody).toContain('Tiingo 不覆盖该市场');
    });
    it('the chart code loads on the client only, behind a boundary', () => {
        const src = readFileSync('components/chart/DecisionChart.tsx', 'utf8');
        expect(src).toMatch(/dynamic\(\(\) => import\('@\/components\/chart\/PriceChart'\), \{\s*ssr: false/);
        expect(src).toContain('<ChartBoundary');
        expect(ChartBoundary.getDerivedStateFromError()).toEqual({ failed: true });
    });
});
