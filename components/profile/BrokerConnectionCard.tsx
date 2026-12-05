import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Building2, CandlestickChart, Coins, LineChart, Waypoints } from 'lucide-react';
import type { MarketDataStatus } from '@/lib/market/data-status';
import type { IbkrStatus } from '@/lib/actions/ibkr.actions';
import IbkrConnectionForm from '@/components/ibkr/IbkrConnectionForm';

// IBKR (R10) is pulled every day through the Flex Web Service: its row holds the token form, the last pull and "Pull now".
// Schwab has no usable API: its row says how data gets in (CSV import on /ledger), when it last did, and whether the
// ledger matched the latest Schwab numbers. The market-data row lists each tracked symbol's newest stored Tiingo bar;
// below it, one row per data source with its key and when it last answered.
type LedgerSummary = { lastImportAt: string | null; reconciled: boolean | null };

export default async function BrokerConnectionCard({ status, ledger, ibkr }: { status: MarketDataStatus; ledger: LedgerSummary; ibkr: IbkrStatus }) {
    const t = await getTranslations('BrokerConnectionCard');
    const locale = await getLocale();
    const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const okCount = status.symbols.filter((s) => s.state === 'ok').length;
    const keyPill = (k: 'user' | 'server' | 'none') => (k === 'user' ? t('keyUser') : k === 'server' ? t('keyServer') : t('keyNone'));
    const lastOk = (iso: string | null) => (iso ? t('lastSuccess', { time: when(iso) }) : t('noSuccessYet'));
    const u = status.tiingoUsage;

    const sources = [
        { name: 'Tiingo', icon: Waypoints, how: t('tiingoHow'), key: status.keys.tiingo, health: status.health.tiingo, extra: t('tiingoUsage', { hour: u.hour, hourly: u.hourlyBudget, day: u.day, daily: u.dailyBudget }) },
        { name: 'Finnhub', icon: LineChart, how: t('finnhubHow'), key: status.keys.finnhub, health: status.health.finnhub, extra: null },
        { name: 'Alpha Vantage', icon: Coins, how: t('alphaVantageHow'), key: status.keys.alphavantage, health: status.health.alphavantage, extra: null },
    ];

    return (
        <ul className="row-list">
            <li id="ibkr" className="flex items-start gap-3 px-3.5 py-3">
                <span className="bento-ico"><Building2 /></span>
                <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t('ibkr')}</p>
                    <p className="mb-2 text-[12px] text-faint">{t('ibkrHow')}</p>
                    <IbkrConnectionForm status={ibkr} />
                </div>
                {ibkr.connected && ibkr.lastSyncOk !== undefined && (
                    <span className={`pill ${ibkr.lastSyncOk ? 'is-up' : 'is-down'}`}>{ibkr.lastSyncOk ? t('ibkrOk') : t('ibkrFailed')}</span>
                )}
            </li>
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
                    <p className="text-[12px] text-faint">{t('marketDataHow', { date: status.expected })}</p>
                    <ul className="mt-1.5 grid gap-0.5 text-[12px] tabular-nums">
                        {status.symbols.map((s) => (
                            <li key={s.symbol} className="flex gap-2">
                                <span className="w-12 font-semibold">{s.symbol}</span>
                                {s.state === 'empty'
                                    ? <span className="text-down">{t('noHistory')}</span>
                                    : <span className={s.state === 'stale' ? 'text-down' : 'text-faint'}>{t('lastBar', { date: s.lastDate, close: s.lastClose.toFixed(2), bars: s.bars })}</span>}
                            </li>
                        ))}
                    </ul>
                </div>
                <span className={`pill ${okCount === status.symbols.length ? 'is-up' : 'is-down'}`}>{t('okCount', { ok: okCount, total: status.symbols.length })}</span>
            </li>
            {sources.map(({ name, icon: Icon, how, key, health, extra }) => (
                <li key={name} className="flex items-start gap-3 px-3.5 py-3">
                    <span className="bento-ico"><Icon /></span>
                    <div className="min-w-0 flex-1">
                        <p className="font-semibold">{name}</p>
                        <p className="text-[12px] text-faint">{how}</p>
                        <p className="text-[12px] text-faint">
                            {lastOk(health.lastSuccessAt)}
                            {health.lastFailureAt && (!health.lastSuccessAt || health.lastFailureAt > health.lastSuccessAt)
                                ? ` · ${t('lastFailure', { time: when(health.lastFailureAt), error: health.lastError ?? '' })}`
                                : ''}
                        </p>
                        {extra && <p className="text-[12px] text-faint tabular-nums">{extra}</p>}
                    </div>
                    <span className={`pill ${key === 'none' ? '' : 'is-up'}`}>{keyPill(key)}</span>
                </li>
            ))}
        </ul>
    );
}
