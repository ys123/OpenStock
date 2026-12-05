import { getLocale, getTranslations } from 'next-intl/server';
import Panel from '@/components/Panel';
import LedgerImport from '@/components/ledger/LedgerImport';
import StatementForm from '@/components/ledger/StatementForm';
import ManualEntryForm from '@/components/ledger/ManualEntryForm';
import EntryList from '@/components/ledger/EntryList';
import ValueTable from '@/components/ledger/ValueTable';
import EntryAuditCard from '@/components/ledger/EntryAuditCard';
import PendingEventsCard from '@/components/ledger/PendingEventsCard';
import { getPendingEvents } from '@/lib/actions/events.actions';
import { getEntryAudit } from '@/lib/market/entry-audit';
import { getLedger } from '@/lib/actions/ledger.actions';
import { basketInForce } from '@/lib/market/is-fund';
import { formatCents } from '@/lib/ledger/money';
import { getLedgerPrices } from '@/lib/ledger/prices';
import { valueLedger } from '@/lib/ledger/value';
import { getDividendSnapshots } from '@/lib/actions/dividends.actions';

export async function generateMetadata() {
    const t = await getTranslations('LedgerPage');
    return { title: `${t('metaTitle')} | OpenStock` };
}

export default async function LedgerPage() {
    const t = await getTranslations('LedgerPage');
    const locale = await getLocale();
    const view = await getLedger();
    const symbols = Object.keys(view.holdings.positions).sort();
    const r = view.reconcile;
    const held = symbols.filter((s) => view.holdings.positions[s] !== 0);
    const fills = view.entries.flatMap((e) => (e.kind === 'fill' ? [{ date: e.effectiveDate, symbol: e.symbol, price: e.price, qty: e.qty }] : []));
    const [prices, dividends, audit, pendingEvents] = await Promise.all([getLedgerPrices(symbols), getDividendSnapshots(held).catch(() => ({})), getEntryAudit(fills), getPendingEvents()]);
    const value = valueLedger(view.entries, prices.prices);
    // Next ex-date per holding, from the stored Tiingo history (estimated from the usual gap unless already listed)
    const nextEx = Object.fromEntries(held.map((s) => {
        const d = (dividends as Record<string, { nextExDate: string | null; nextEstimated: boolean }>)[s];
        return [s, d?.nextExDate ? { date: d.nextExDate, estimated: d.nextEstimated } : null];
    }));
    const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

    return (
        <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
            <div className="flex min-w-0 flex-col gap-3">
                <Panel title={t('holdingsTitle')} sub={t('holdingsSub')}>
                    <ValueTable value={value} prices={prices} nextEx={nextEx} />
                </Panel>

                <Panel title={t('audit.title')} sub={t('audit.sub')}>
                    <EntryAuditCard audit={audit} />
                </Panel>

                <Panel title={t('reconcileTitle')} sub={view.statement ? t('reconcileSub', { date: view.statement.asOf }) : t('reconcileNone')}>
                    {r ? (
                        <div className="p-4 text-[13px] tabular-nums">
                            <p className={`mb-2 font-semibold ${r.ok ? 'text-up' : 'text-down'}`}>{r.ok ? t('reconcileOk') : t('reconcileBad')}</p>
                            <table className="w-full">
                                <thead className="text-faint"><tr><th className="text-start font-medium">{t('symbol')}</th><th className="text-end font-medium">{t('ledger')}</th><th className="text-end font-medium">{t('statement')}</th><th className="text-end font-medium">{t('diff')}</th></tr></thead>
                                <tbody>
                                    {r.positions.map((p) => (
                                        <tr key={p.symbol} className={p.diff ? 'text-down' : ''}><td>{p.symbol}</td><td className="text-end">{p.ledger}</td><td className="text-end">{p.statement}</td><td className="text-end">{p.diff}</td></tr>
                                    ))}
                                    <tr className={Math.abs(r.cash.diff) > 1 ? 'text-down' : ''}><td>{t('cash')}</td><td className="text-end">{formatCents(r.cash.ledger)}</td><td className="text-end">{formatCents(r.cash.statement)}</td><td className="text-end">{formatCents(r.cash.diff)}</td></tr>
                                </tbody>
                            </table>
                        </div>
                    ) : <p className="p-4 text-[13px] text-faint">{t('reconcileHelp')}</p>}
                </Panel>

                <Panel title={t('entriesTitle')} sub={t('entriesSub', { count: view.entries.length })}>
                    <EntryList entries={view.entries} />
                </Panel>
            </div>

            <div className="flex min-w-0 flex-col gap-3">
                <Panel title={t('pendingEventsTitle')} sub={t('pendingEventsSub', { count: pendingEvents.length })}>
                    <PendingEventsCard events={pendingEvents} />
                </Panel>
                <Panel
                    title={t('importTitle')}
                    sub={view.lastImport ? t('lastImport', { time: when(view.lastImport.at), added: view.lastImport.added, skipped: view.lastImport.skipped }) : t('neverImported')}
                >
                    <LedgerImport />
                </Panel>
                <Panel title={t('statementTitle')}>
                    <StatementForm symbols={symbols.length ? symbols : await basketInForce()} />
                </Panel>
                <Panel title={t('manualTitle')} sub={t('manualSub')}>
                    <ManualEntryForm />
                </Panel>
                {view.rules.length > 0 && (
                    <Panel title={t('rulesTitle')}>
                        <ul className="row-list text-[13px]">
                            {view.rules.map((rule) => (
                                <li key={rule.action} className="flex justify-between px-3.5 py-2"><span>{rule.action}</span><span className="text-faint">{t(`types.${rule.type}`)}</span></li>
                            ))}
                        </ul>
                    </Panel>
                )}
            </div>
        </div>
    );
}
