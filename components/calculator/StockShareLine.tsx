'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { logReminder, type StockShareView } from '@/lib/actions/reminders.actions';
import { nowInNewYork } from '@/lib/nyse-calendar';

const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

// R39 (requirements §10): the stock share against the reference share from Profile. More than 5 points off is a
// reminder (logged once a day); the months to bring it back assume this month's amount and unchanged prices.
export default function StockShareLine({ view }: { view: StockShareView }) {
    const t = useTranslations('StockShare');
    const r = view.result;
    const alert = !!r?.alert;
    useEffect(() => { if (alert) logReminder('stock_share', nowInNewYork().date).catch(() => {}); }, [alert]);
    const points = r ? Math.abs(r.deviation * 100).toFixed(1) : '';
    return (
        <section className={alert ? 'card flex flex-col gap-1 border-down/50 p-3.5 text-[13px]' : 'card flex flex-col gap-1 p-3.5 text-[13px]'} data-reminder={alert ? 'stock_share' : undefined}>
            <b>{t('title')}</b>
            {view.missingPrices.length > 0 ? <p className="text-faint">{t('missing', { symbols: view.missingPrices.join(', ') })}</p>
                : !r ? <p className="text-faint">{t('empty')}</p> : (<>
                    <p className="num">{t('line', { share: pct(r.share), target: pct(view.target), stock: usd(view.stockCents), total: usd(view.totalCents) })}</p>
                    <p className={alert ? 'text-down' : 'text-faint'}>
                        {!alert ? t('ok', { points }) : r.months === null ? t('noMonth', { points }) : t(r.direction === 'etf' ? 'overEtf' : 'overStock', { points, months: r.months })}
                    </p>
                    {alert && r.months !== null && view.monthKey && <p className="text-faint">{t('assume', { amount: usd(view.monthCents), month: view.monthKey })}</p>}
                </>)}
        </section>
    );
}
