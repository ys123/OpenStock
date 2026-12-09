'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';
import ChartBoundary from '@/components/chart/ChartBoundary';
import { INTERVALS, WATCH_RANGES, defaultInterval, watchSpec, type Basis, type WatchRange } from '@/lib/chart/spec';
import type { Interval } from '@/lib/chart/series';
import type { WatchData } from '@/lib/chart/store';
import { cn } from '@/lib/utils';

export const WATCH_HEIGHT = 420;

const PriceChart = dynamic(() => import('@/components/chart/PriceChart'), {
    ssr: false,
    loading: () => <div style={{ height: WATCH_HEIGHT }} className="animate-pulse rounded-lg bg-hover/60" aria-busy="true" />,
});

function Group<T extends string>({ label, items, value, onChange, text }: { label: string; items: readonly T[]; value: T; onChange: (v: T) => void; text: (v: T) => string }) {
    return (
        <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
            {items.map((v) => (
                <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
                    className={cn('btn h-7 px-2', value === v ? 'btn-primary' : 'btn-ghost')}>{text(v)}</button>
            ))}
        </div>
    );
}

// R29/R30: the watch chart. Long spans and several line types, nothing from the plan: no buys, average cost, limit,
// order link or normal range. Deep in time span, not in frequency.
export default function WatchChart({ data }: { data: WatchData }) {
    const t = useTranslations('Chart');
    const locale = useLocale();
    const [range, setRangeState] = useState<WatchRange>('1y');
    const [interval, setIntervalKind] = useState<Interval>(defaultInterval('1y'));
    const [line, setLine] = useState<Basis>('post');
    const [candles, setCandles] = useState(false);
    const w = Math.round(data.withholding * 100);
    const setRange = (r: WatchRange) => { setRangeState(r); setIntervalKind(defaultInterval(r)); };

    const spec = useMemo(() => watchSpec(data, {
        range, interval, line, candles,
        labels: {
            trPost: t('trPost', { w }), trPre: t('trPre'), price: t('price'), dividend: t('dividend'),
            split: (r) => t('split', { ratio: r }), event: (type) => t(`events.${type as 'lockup_expiry'}`), earnings: t('earnings'),
        },
    }), [data, range, interval, line, candles, t, w]);

    const empty = <div style={{ height: WATCH_HEIGHT }} className="grid place-items-center text-[13px] text-faint">{t('loadFailed')}</div>;
    const lineText = (b: Basis) => (b === 'post' ? t('basisPost') : b === 'pre' ? t('basisPre') : t('price'));

    return (
        <div className="flex flex-col gap-2 p-3" data-chart="watch">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <Group label={t('rangeLabel')} items={WATCH_RANGES} value={range} onChange={setRange} text={(r) => t(`ranges.${r}`)} />
                <Group label={t('intervalLabel')} items={INTERVALS} value={interval} onChange={setIntervalKind} text={(i) => t(`intervals.${i}`)} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <Group label={t('lineLabel')} items={['post', 'pre', 'price'] as const} value={line} onChange={setLine} text={lineText} />
                <button type="button" onClick={() => setCandles((c) => !c)} aria-pressed={candles && line === 'price'} disabled={line !== 'price'}
                    title={line !== 'price' ? t('candlesHint') : undefined}
                    className={cn('btn h-7 px-2', candles && line === 'price' ? 'btn-primary' : 'btn-ghost')}>{t('candles')}</button>
            </div>
            <p className="text-[12px] text-faint">{line === 'post' ? t('trPost', { w }) : line === 'pre' ? t('trPre') : t('price')}</p>
            <ChartBoundary fallback={empty}>
                <PriceChart spec={spec} height={WATCH_HEIGHT} locale={locale} />
            </ChartBoundary>
            <div className="flex flex-col gap-1 text-[12px] text-faint">
                <p className="text-end" data-source>{data.stale ? t('sourceStale', { date: data.lastDate }) : t('source', { date: data.lastDate })}</p>
            </div>
        </div>
    );
}
