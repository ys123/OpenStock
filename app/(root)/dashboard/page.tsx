import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import Calculator from '@/components/calculator/Calculator';
import Panel from '@/components/Panel';
import { getLedger } from '@/lib/actions/ledger.actions';
import { basketInForce } from '@/lib/market/is-fund';
import { formatCents } from '@/lib/ledger/money';
import { getLedgerPrices } from '@/lib/ledger/prices';
import { sumTotals, valueLedger } from '@/lib/ledger/value';
import { getIbkrStatus } from '@/lib/actions/ibkr.actions';
import { getStoredLatest } from '@/lib/market/daily-bars';
import { assessFreshness } from '@/lib/market/freshness';
import { nowInNewYork } from '@/lib/nyse-calendar';
import { getFundingState } from '@/lib/actions/funding.actions';
import { getOrderSettings } from '@/lib/actions/order-settings.actions';
import { getBoundaryChoices } from '@/lib/actions/boundary.actions';
import { orderCycle } from '@/lib/boundary';
import StockReviewCard from '@/components/StockReviewCard';
import { getStockReviews } from '@/lib/actions/stock-plan.actions';

export async function generateMetadata() {
    const t = await getTranslations('Dashboard');
    return { title: `${t('title')} | OpenStock` };
}

// Overview (T4): what to do this week, and nothing else. This week's order card (the /plan calculator, first section
// only), the account's total return at the last close (distributions included), the next buy date, and how fresh
// the stored daily bars are. No market tiles, heatmaps or news.
export default async function Dashboard() {
    const [t, locale] = await Promise.all([getTranslations('Dashboard'), getLocale()]);
    const today = nowInNewYork().date;
    const [funding, orderSettings, choices, reviews] = await Promise.all([getFundingState(), getOrderSettings(), getBoundaryChoices(), getStockReviews()]);
    // A merged boundary week (R17) moves the next buy to d1
    const cycle = orderCycle(today, new Set(orderSettings?.closed ?? []), funding.schedule, choices);

    // Both accounts (R10), each valued on its own and then added up
    const [schwab, ibkr, ibkrStatus] = await Promise.all([
        getLedger('schwab').catch(() => null),
        getLedger('ibkr').catch(() => null),
        getIbkrStatus().catch(() => null),
    ]);
    const views = [schwab, ibkr].filter((v) => v !== null && v.entries.length > 0) as NonNullable<typeof schwab>[];
    const symbols = [...new Set(views.flatMap((v) => Object.keys(v.holdings.positions)))].sort();
    const schwabHeld = schwab ? Object.keys(schwab.holdings.positions).filter((s) => schwab.holdings.positions[s] !== 0) : [];
    const basket = await basketInForce();
    const [prices, latest] = await Promise.all([
        symbols.length ? getLedgerPrices(symbols) : views.length ? { prices: {} as Record<string, number | null> } : null,
        getStoredLatest([...new Set([...schwabHeld, ...basket])]),
    ]);
    const perAccount = prices ? views.map((v) => ({ account: v.account, totals: valueLedger(v.entries, prices.prices).totals })) : [];
    const totals = perAccount.length ? sumTotals(perAccount.map((a) => a.totals)) : null;
    const token = ibkrStatus?.connected ? ibkrStatus.token : undefined;
    const fresh = Object.entries(latest).map(([symbol, row]) => ({ symbol, ...assessFreshness(row?.date ?? null) }));
    const staleList = fresh.filter((f) => f.stale);
    const newest = fresh.reduce<string | null>((m, f) => (f.lastDate && (!m || f.lastDate > m) ? f.lastDate : m), null);

    const fmt = (s: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) => {
        const [y, m, d] = s.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, { ...opts, timeZone: 'UTC' });
    };
    const signed = (n: number) => `${n > 0 ? '+' : ''}${formatCents(n)}`;
    const tone = (n: number | null) => (!n ? '' : n > 0 ? 'text-up' : 'text-down');
    const tile = 'flex flex-col gap-1 p-4 text-[13px]';

    return (
        <div className="mx-auto grid w-full max-w-[1100px] items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
            <div className="flex min-w-0 flex-col gap-3">
                {/* R26: a stock 30% under its average cost gets one review card (never a sell prompt) */}
                {reviews.map((r) => <StockReviewCard key={r.symbol} review={r} />)}
                <Calculator compact />
            </div>

            <div className="flex min-w-0 flex-col gap-3">
                {token && token.state !== 'ok' && (
                    <Link href="/profile#broker-connection" className="card block p-3 text-[13px] text-down">
                        {token.state === 'expired' ? t('ibkrTokenExpired') : t('ibkrTokenExpiring', { days: token.daysLeft })}
                    </Link>
                )}
                <Panel title={t('totalReturnTitle')} sub={t('totalReturnSub')}>
                    <div className={tile}>
                        {totals && totals.totalReturnCents !== null ? (
                            <>
                                <span className={`num text-[24px] font-bold ${tone(totals.totalReturnCents)}`}>{signed(totals.totalReturnCents)}</span>
                                {totals.totalReturnPct !== null && (
                                    <span className={`num ${tone(totals.totalReturnCents)}`}>{`${totals.totalReturnPct > 0 ? '+' : ''}${(totals.totalReturnPct * 100).toFixed(2)}%`}</span>
                                )}
                                <span className="text-faint">
                                    {t('totalReturnSplit', {
                                        price: totals.unrealizedCents === null ? '—' : signed(totals.unrealizedCents + totals.realizedCents),
                                        dist: signed(totals.distributionsNetCents),
                                    })}
                                </span>
                                {perAccount.length > 1 && (
                                    <span className="text-faint">
                                        {perAccount.map((a) => `${t(`accounts.${a.account}`)} ${a.totals.totalReturnCents === null ? '—' : signed(a.totals.totalReturnCents)}`).join(' · ')}
                                    </span>
                                )}
                                <Link href="/ledger" className="text-faint underline">{t('openLedger')}</Link>
                            </>
                        ) : (
                            <span className="text-faint">{views.length ? t('totalReturnNoPrice') : t('totalReturnEmpty')}</span>
                        )}
                    </div>
                </Panel>

                <Panel title={t('nextBuyTitle')}>
                    <div className={tile}>
                        {cycle ? (
                            <>
                                <span className="num text-[20px] font-bold">{fmt(cycle.next)}</span>
                                <span className="text-faint">
                                    {cycle.next === today ? t('nextBuyToday') : t('nextBuyIn', { index: cycle.dates.indexOf(cycle.next) + 1, count: cycle.dates.length, month: fmt(cycle.next, { month: 'long' }) })}
                                </span>
                            </>
                        ) : <span className="text-faint">—</span>}
                    </div>
                </Panel>

                <Panel title={t('freshnessTitle')} sub={t('freshnessSub')}>
                    <div className={tile}>
                        {staleList.length === 0 && newest ? (
                            <span>{t('freshnessOk', { date: fmt(newest) })}</span>
                        ) : (
                            <span className="text-down">{t('freshnessStale', { symbols: staleList.map((f) => f.symbol).join(', ') })}</span>
                        )}
                        <ul className="mt-1 flex flex-col gap-0.5 text-[12px]">
                            {fresh.map((f) => (
                                <li key={f.symbol} className={`flex justify-between ${f.stale ? 'text-down' : 'text-faint'}`}>
                                    <span className="mono">{f.symbol}</span>
                                    <span className="num">{f.lastDate ? fmt(f.lastDate, { month: 'numeric', day: 'numeric' }) : t('freshnessNone')}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </Panel>
            </div>
        </div>
    );
}
