'use client';

import { useEffect, useRef, useState } from 'react';
import {
    AreaSeries, CandlestickSeries, ColorType, CrosshairMode, LineSeries, LineStyle, PriceScaleMode, createChart, createSeriesMarkers,
    type IChartApi, type ISeriesApi, type SeriesMarker, type SeriesType, type Time,
} from 'lightweight-charts';
import type { ChartSpec, LineKind, MarkerKind, PriceLineSpec } from '@/lib/chart/spec';

// R28/R30: the one chart component. It draws a ChartSpec (lib/chart/spec.ts) with lightweight-charts (Apache-2.0,
// by TradingView; no logo on the chart at the user's request: the NOTICE and a link to tradingview.com are at the
// bottom of Profile, as the library's licence allows, and in THIRD_PARTY_NOTICES). Everything
// runs in this page's own code: no script or iframe from another site. No volume, indicators or drawing tools.

// The app's dark theme as hex (the canvas doesn't read CSS variables)
const C = {
    bg: '#1f1e1a', text: '#a29f96', grid: 'rgba(255,255,255,0.04)', border: '#3a3832',
    trPost: '#5fd3be', trPre: '#8fb4e8', price: '#d8d4ca', compare: ['#5fd3be', '#e6b35a', '#b39cf0', '#e88a7a'],
    buy: '#5fd3be', dividend: '#8f8b80', split: '#e6b35a', event: '#e88a7a', earnings: '#b39cf0',
    avgCost: '#d8d4ca', limit: '#e6b35a', prevClose: '#8f8b80', band: 'rgba(143,180,232,0.12)', bandLine: 'rgba(143,180,232,0.45)',
    up: '#9fd7a8', down: '#e8a497',
};

const lineColor = (kind: LineKind, i: number) => (kind === 'compare' ? C.compare[i % C.compare.length] : C[kind]);
const markerStyle: Record<MarkerKind, Pick<SeriesMarker<Time>, 'color' | 'shape'> & { position: 'aboveBar' | 'belowBar' | 'atPriceMiddle' }> = {
    buy: { color: C.buy, shape: 'circle', position: 'atPriceMiddle' },
    dividend: { color: C.dividend, shape: 'arrowUp', position: 'belowBar' },
    split: { color: C.split, shape: 'square', position: 'belowBar' },
    event: { color: C.event, shape: 'square', position: 'aboveBar' },
    earnings: { color: C.earnings, shape: 'circle', position: 'aboveBar' },
};
const priceLineStyle: Record<PriceLineSpec['kind'], { color: string; style: LineStyle }> = {
    avgCost: { color: C.avgCost, style: LineStyle.Dashed },
    limit: { color: C.limit, style: LineStyle.Solid },
    prevClose: { color: C.prevClose, style: LineStyle.Dotted },
};

export type PriceChartProps = {
    spec: ChartSpec;
    height: number;
    locale: string;
    /** Extra lines shown while the crosshair is on a point (e.g. the buys of that week). */
    details?: Record<string, string[]>;
    /** Intraday: times are "YYYY-MM-DDTHH:mm" New York wall-clock labels, drawn as UTC seconds. */
    intraday?: boolean;
};

const toTime = (t: string, intraday: boolean): Time => (intraday ? (Math.floor(Date.parse(`${t}:00Z`) / 1000) as Time) : (t as Time));

export default function PriceChart({ spec, height, locale, details, intraday = false }: PriceChartProps) {
    const host = useRef<HTMLDivElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const [hover, setHover] = useState<{ x: number; lines: string[] } | null>(null);

    useEffect(() => {
        const el = host.current;
        if (!el) return;
        const pct = spec.percent;
        const fmtPrice = (v: number) => (pct ? `${v > 0 ? '+' : ''}${v.toFixed(1)}%` : v >= 1000 ? v.toFixed(0) : v.toFixed(2));
        const chart = createChart(el, {
            autoSize: true,
            layout: { background: { type: ColorType.Solid, color: C.bg }, textColor: C.text, attributionLogo: false, fontSize: 11 },
            grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
            rightPriceScale: { borderColor: C.border, mode: spec.logScale && !pct ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal },
            timeScale: { borderColor: C.border, timeVisible: intraday, secondsVisible: false },
            crosshair: { mode: CrosshairMode.Magnet },
            localization: { locale, priceFormatter: fmtPrice },
            handleScale: { axisPressedMouseMove: { time: true, price: false } },
        });
        chartRef.current = chart;

        // The normal range first, under everything: the upper edge filled, the lower edge filled with the background
        if (spec.band) {
            const upper = chart.addSeries(AreaSeries, { lineColor: C.bandLine, lineWidth: 1, lineStyle: LineStyle.Dashed, topColor: C.band, bottomColor: C.band, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
            upper.setData(spec.band.upper.map((p) => ({ time: toTime(p.time, intraday), value: p.value })));
            const lower = chart.addSeries(AreaSeries, { lineColor: C.bandLine, lineWidth: 1, lineStyle: LineStyle.Dashed, topColor: C.bg, bottomColor: C.bg, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
            lower.setData(spec.band.lower.map((p) => ({ time: toTime(p.time, intraday), value: p.value })));
        }

        let markerHost: ISeriesApi<SeriesType> | null = null;
        let mainLine: ISeriesApi<SeriesType> | null = null;
        if (spec.candles) {
            const s = chart.addSeries(CandlestickSeries, { upColor: C.up, downColor: C.down, borderVisible: false, wickUpColor: C.up, wickDownColor: C.down, priceLineVisible: false });
            s.setData(spec.candles.map((c) => ({ time: toTime(c.time, intraday), open: c.open, high: c.high, low: c.low, close: c.close })));
            markerHost = s;
        }
        spec.lines.forEach((l, i) => {
            const s = chart.addSeries(LineSeries, {
                color: lineColor(l.kind, i), lineWidth: l.main ? 2 : 1, priceLineVisible: false, lastValueVisible: l.main || l.kind === 'compare',
                crosshairMarkerVisible: true,
            });
            s.setData(l.data.map((p) => ({ time: toTime(p.time, intraday), value: p.value })));
            if (l.kind === 'price' && !markerHost) markerHost = s;
            if (l.main && !mainLine) mainLine = s;
        });
        // assigned inside the forEach above, which TypeScript does not follow. Without a price line or candles (the
        // watch chart on a total-return line) the markers go on the main line.
        const host2 = (markerHost ?? mainLine) as ISeriesApi<SeriesType> | null;
        if (host2) {
            for (const p of spec.priceLines) {
                const st = priceLineStyle[p.kind];
                host2.createPriceLine({ price: p.price, color: st.color, lineWidth: 1, lineStyle: st.style, axisLabelVisible: true, title: p.label });
            }
            if (spec.markers.length) {
                createSeriesMarkers(host2, spec.markers.map((m) => {
                    const st = markerStyle[m.kind];
                    return m.kind === 'buy' && m.price
                        ? { time: toTime(m.time, intraday), position: 'atPriceMiddle' as const, price: m.price, color: st.color, shape: st.shape, size: 0.8 }
                        : { time: toTime(m.time, intraday), position: st.position === 'atPriceMiddle' ? 'belowBar' as const : st.position, color: st.color, shape: st.shape, size: 0.6 };
                }));
            }
        }
        chart.timeScale().fitContent();

        const lookup = details ?? {};
        chart.subscribeCrosshairMove((param) => {
            const key = typeof param.time === 'string' ? param.time : null;
            const lines = key ? lookup[key] : undefined;
            setHover(lines && param.point ? { x: param.point.x, lines } : null);
        });
        return () => {
            chart.remove();
            chartRef.current = null;
        };
    }, [spec, locale, details, intraday]);

    return (
        <div className="relative w-full" style={{ height }}>
            <div ref={host} className="absolute inset-0" />
            {hover && (
                <div className="pointer-events-none absolute top-2 z-10 rounded-md border border-border bg-card px-2 py-1 text-[11.5px] tabular-nums shadow"
                    style={{ left: Math.max(4, Math.min(hover.x + 12, (host.current?.clientWidth ?? 300) - 220)) }}>
                    {hover.lines.map((l, i) => <p key={i}>{l}</p>)}
                </div>
            )}
        </div>
    );
}
