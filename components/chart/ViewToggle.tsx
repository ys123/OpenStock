'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { recordViewSwitch } from '@/lib/actions/chart.actions';
import { CHART_VIEWS, type ChartView } from '@/lib/chart/view';
import { cn } from '@/lib/utils';

// R29: the decision / watch switch on a stock page in the plan (?view=plan / ?view=watch). Each switch is logged for
// the review page. A symbol out of the plan has the watch view only, so it gets a note instead of the switch.
export default function ViewToggle({ symbol, view, inPlan }: { symbol: string; view: ChartView; inPlan: boolean }) {
    const t = useTranslations('Chart');
    if (!inPlan) return <p className="text-[12px] text-faint" data-view-only="watch">{t('viewWatchOnly')}</p>;
    const base = `/stocks/${encodeURIComponent(symbol)}`;
    return (
        <div className="flex gap-1 text-[12px]" role="group" aria-label={t('viewLabel')} data-view-toggle>
            {CHART_VIEWS.map((v) => (
                <Link key={v} href={`${base}?view=${v}`} scroll={false} aria-current={view === v ? 'page' : undefined}
                    onClick={() => { if (v !== view) void recordViewSwitch(symbol, v); }}
                    className={cn('btn h-7 px-2', view === v ? 'btn-primary' : 'btn-ghost')}>
                    {v === 'plan' ? t('viewPlan') : t('viewWatch')}
                </Link>
            ))}
        </div>
    );
}
