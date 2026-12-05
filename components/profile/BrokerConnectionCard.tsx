import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import type { IbkrStatus } from '@/lib/actions/ibkr.actions';
import IbkrConnectionForm from '@/components/ibkr/IbkrConnectionForm';

// The brokers only (R16): IBKR (R10) is pulled every day through the Flex Web Service, its row holds the token form,
// the last pull and "Pull now" (setup steps folded). Schwab has no usable API: its row says how data gets in (CSV
// import on /ledger), when it last did, and whether the ledger matched the latest Schwab numbers. Data sources and
// daily bars are system status and live in DataSourcesCard, in the right column.
export type LedgerSummary = { lastImportAt: string | null; reconciled: boolean | null };

export default function BrokerConnectionCard({ ledger, ibkr }: { ledger: LedgerSummary; ibkr: IbkrStatus }) {
    const t = useTranslations('BrokerConnectionCard');
    const locale = useLocale();
    const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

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
        </ul>
    );
}
