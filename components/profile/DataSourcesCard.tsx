import { useLocale, useTranslations } from 'next-intl';
import { CandlestickChart, Coins, LineChart, Waypoints } from 'lucide-react';
import type { MarketDataStatus, SymbolDataStatus } from '@/lib/market/data-status';

// System status (R16), in Profile's right column: one row per data source with its key and when it last answered, and
// one summary row for the stored daily bars ("13/19 OK"). Symbols with a problem (nothing stored, stale) always show
// under the summary; the full per-symbol list is folded.
export default function DataSourcesCard({ status }: { status: MarketDataStatus }) {
    const t = useTranslations('BrokerConnectionCard');
    const locale = useLocale();
    const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const okCount = status.symbols.filter((s) => s.state === 'ok').length;
    // Nothing stored, stale, or the last request failed (R18)
    const problems = status.symbols.filter((s) => s.state !== 'ok' || s.failure);
    const keyPill = (k: 'user' | 'server' | 'none') => (k === 'user' ? t('keyUser') : k === 'server' ? t('keyServer') : t('keyNone'));
    const lastOk = (iso: string | null) => (iso ? t('lastSuccess', { time: when(iso) }) : t('noSuccessYet'));
    const u = status.tiingoUsage;

    const sources = [
        { name: 'Tiingo', icon: Waypoints, how: t('tiingoHow'), key: status.keys.tiingo, health: status.health.tiingo, extra: `${t('tiingoUsage', { hour: u.hour, hourly: u.hourlyBudget, day: u.day, daily: u.dailyBudget })}${u.plan === 'power' ? ' · Power' : ''}` },
        { name: 'Finnhub', icon: LineChart, how: t('finnhubHow'), key: status.keys.finnhub, health: status.health.finnhub, extra: null },
        { name: 'Alpha Vantage', icon: Coins, how: t('alphaVantageHow'), key: status.keys.alphavantage, health: status.health.alphavantage, extra: null },
    ];
    const line = (s: SymbolDataStatus) => (
        <li key={s.symbol} className="flex gap-2" data-symbol={s.symbol}>
            <span className="w-12 flex-none font-semibold">{s.symbol}</span>
            <span className="min-w-0">
                {s.state === 'empty'
                    ? !s.failure && <span className="text-down">{s.requested ? t('noHistory') : t('waitingFill')}</span>
                    : <span className={s.state === 'stale' ? 'text-down' : 'text-faint'}>{t('lastBar', { date: s.lastDate, close: s.lastClose.toFixed(2), bars: s.bars })}</span>}
                {s.failure && (
                    <span className="text-down">{s.state === 'empty' ? '' : ' · '}{t('barFailure', { reason: t(`barReasons.${s.failure.reason}`), time: when(s.failure.at) })}</span>
                )}
            </span>
        </li>
    );

    return (
        <ul className="row-list">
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
            <li id="daily-bars" className="flex items-start gap-3 px-3.5 py-3">
                <span className="bento-ico"><CandlestickChart /></span>
                <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t('barsSummary', { ok: okCount, total: status.symbols.length })}</p>
                    <p className="text-[12px] text-faint">{t('marketDataHow', { date: status.expected })}</p>
                    {problems.length > 0 && <ul className="mt-1.5 grid gap-0.5 text-[12px] tabular-nums" data-testid="bars-problems">{problems.map(line)}</ul>}
                    {status.symbols.length > 0 && (
                        <details className="mt-1.5 text-[12px]">
                            <summary className="cursor-pointer text-faint">{t('barsAll', { total: status.symbols.length })}</summary>
                            <ul className="mt-1 grid gap-0.5 tabular-nums">{status.symbols.map(line)}</ul>
                        </details>
                    )}
                </div>
                <span className={`pill ${okCount === status.symbols.length ? 'is-up' : 'is-down'}`}>{t('okCount', { ok: okCount, total: status.symbols.length })}</span>
            </li>
        </ul>
    );
}
