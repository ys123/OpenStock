'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { deleteManualEntry, type LedgerEntry } from '@/lib/actions/ledger.actions';
import { formatCents } from '@/lib/ledger/money';

export default function EntryList({ entries }: { entries: LedgerEntry[] }) {
    const t = useTranslations('LedgerPage');
    const router = useRouter();
    if (!entries.length) return <p className="p-4 text-[13px] text-faint">{t('noEntries')}</p>;

    const remove = async (e: LedgerEntry) => {
        const r = await deleteManualEntry(e.kind, e.id);
        if (!r.ok) return toast.error(t(`errors.${r.error}`));
        router.refresh();
    };

    return (
        <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
                <thead className="text-faint">
                    <tr className="text-start">
                        <th className="px-3.5 py-2 text-start font-medium">{t('date')}</th>
                        <th className="px-2 py-2 text-start font-medium">{t('what')}</th>
                        <th className="px-2 py-2 text-start font-medium">{t('symbol')}</th>
                        <th className="px-2 py-2 text-end font-medium">{t('shares')}</th>
                        <th className="px-2 py-2 text-end font-medium">{t('price')}</th>
                        <th className="px-3.5 py-2 text-end font-medium">{t('amount')}</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {entries.map((e) => (
                        <tr key={`${e.kind}-${e.id}`} className="border-t border-line">
                            <td className="px-3.5 py-2 whitespace-nowrap">
                                {e.postedDate}
                                {e.effectiveDate !== e.postedDate && <span className="block text-[11px] text-faint">{t('asOfDate', { date: e.effectiveDate })}</span>}
                            </td>
                            <td className="px-2 py-2">
                                {e.kind === 'fill' ? (e.qty > 0 ? t('buy') : t('sell')) : t(`types.${e.type}`)}
                                {e.source === 'manual' && <span className="pill ms-1.5">{t('manual')}</span>}
                            </td>
                            <td className="px-2 py-2 font-semibold">{e.symbol}</td>
                            <td className="px-2 py-2 text-end">{e.kind === 'fill' ? e.qty : ''}</td>
                            <td className="px-2 py-2 text-end">{e.kind === 'fill' ? e.price : ''}</td>
                            <td className={`px-3.5 py-2 text-end ${e.amountCents < 0 ? 'text-down' : ''}`}>{formatCents(e.amountCents)}</td>
                            <td className="pe-2">
                                {e.source === 'manual' && (
                                    <button type="button" className="icon-btn" aria-label={t('delete')} title={t('delete')} onClick={() => remove(e)}><Trash2 /></button>
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
