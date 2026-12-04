import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Building2, CandlestickChart, Sheet, Waypoints } from 'lucide-react';
import type { MarketDataStatus } from '@/lib/market/data-status';

// Schwab has no usable API: its row says how data gets in (CSV import on /ledger), when it last did, and whether the
// ledger matched the latest Schwab numbers. The market-data row lists the daily bars of each ETF in the basket.
type LedgerSummary = { lastImportAt: string | null; reconciled: boolean | null };

export default async function BrokerConnectionCard({ status, ledger }: { status: MarketDataStatus; ledger: LedgerSummary }) {
    const t = await getTranslations('BrokerConnectionCard');
    const locale = await getLocale();
    const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const checkedAt = new Date(status.checkedAt).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const okCount = status.symbols.filter((s) => s.state === 'ok').length;

    return (
        <ul className="row-list">
            <li className="flex items-start gap-3 px-3.5 py-3">
                <span className="bento-ico"><Building2 /></span>
                <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t('schwab')}</p>
                    <p className="text-[12px] text-faint">{t('schwabHow')}</p>
                    <p className="text-[12px] text-faint">{t('schwabTraits')}</p>
                    <p className="text-[12px] text-faint">{ledger.lastImportAt ? t('lastImported', { time: when(ledger.lastImportAt) }) : t('neverImported')}</p>
                    <Link href="/ledger" className="btn btn-ghost mt-2 h-7">{t('goImport')}</Link>
                </div>
                {ledger.reconciled !== null && (
                    <span className={`pill ${ledger.reconciled ? 'is-up' : 'is-down'}`}>{ledger.reconciled ? t('reconciledOk') : t('reconciledBad')}</span>
                )}
            </li>
            <li className="flex items-start gap-3 px-3.5 py-3">
                <span className="bento-ico"><CandlestickChart /></span>
                <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t('marketData')}</p>
                    <p className="text-[12px] text-faint">{t('marketDataHow', { time: checkedAt })}</p>
                    <ul className="mt-1.5 grid gap-0.5 text-[12px] tabular-nums">
                        {status.symbols.map((s) => (
                            <li key={s.symbol} className="flex gap-2">
                                <span className="w-12 font-semibold">{s.symbol}</span>
                                {s.state === 'ok'
                                    ? <span className="text-faint">{t('lastBar', { date: s.lastDate, close: s.lastClose.toFixed(2), bars: s.bars })}{s.source === 'tiingo' ? ` · ${t('viaTiingo')}` : ''}</span>
                                    : <span className="text-down">{s.state === 'empty' ? t('noHistory') : t('unreachable')}</span>}
                            </li>
                        ))}
                    </ul>
                </div>
                <span className={`pill ${okCount === status.symbols.length ? 'is-up' : 'is-down'}`}>{t('okCount', { ok: okCount, total: status.symbols.length })}</span>
            </li>
            <li className="flex items-start gap-3 px-3.5 py-3">
                <span className="bento-ico"><Waypoints /></span>
                <div className="min-w-0 flex-1">
                    <p className="font-semibold">Tiingo</p>
                    <p className="text-[12px] text-faint">{t('tiingoHow')}</p>
                </div>
                <span className={`pill ${status.tiingo === 'none' ? '' : 'is-up'}`}>
                    {status.tiingo === 'user' ? t('keyUser') : status.tiingo === 'server' ? t('keyServer') : t('keyNone')}
                </span>
            </li>
            <li className="flex items-start gap-3 px-3.5 py-3">
                <span className="bento-ico"><Sheet /></span>
                <div className="min-w-0 flex-1">
                    <p className="font-semibold">Twelve Data</p>
                    <p className="text-[12px] text-faint">{t('twelveDataHow')}</p>
                </div>
                <span className={`pill ${status.twelveData === 'none' ? '' : 'is-up'}`}>
                    {status.twelveData === 'user' ? t('keyUser') : status.twelveData === 'server' ? t('keyServer') : t('keyNone')}
                </span>
            </li>
        </ul>
    );
}
