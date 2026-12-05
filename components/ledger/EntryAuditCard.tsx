import { getTranslations } from 'next-intl/server';
import { MIN_FILLS, type EntryAudit } from '@/lib/ledger/entry-audit';

const pp = (x: number) => `${x > 0 ? '+' : ''}${(x * 100).toFixed(2)}%`;

// Entry audit (T6): my buy fills against a random day of the same week, by the dip over the next 5 and 21 sessions.
export default async function EntryAuditCard({ audit }: { audit: EntryAudit }) {
    const t = await getTranslations('LedgerPage.audit');
    const row = (label: string, s: EntryAudit['diff5']) => (
        <div className="flex justify-between">
            <dt className="text-faint">{label}</dt>
            <dd className="num">{s ? `${pp(s.mean)}${s.t !== null ? ` · t = ${s.t.toFixed(2)}` : ''}` : '—'}</dd>
        </div>
    );
    return (
        <div className="flex flex-col gap-2 p-4 text-[13px]">
            <p className={`font-semibold ${audit.verdict === 'worse' ? 'text-down' : ''}`}>
                {audit.verdict === 'insufficient' ? t('insufficient', { min: MIN_FILLS }) : audit.verdict === 'worse' ? t('worse') : t('noDifference')}
            </p>
            <dl className="flex flex-col gap-1">
                <div className="flex justify-between"><dt className="text-faint">{t('n')}</dt><dd className="num">{audit.n}</dd></div>
                {row(t('diff5'), audit.diff5)}
                {row(t('diff21'), audit.diff21)}
            </dl>
            <p className="text-[12px] text-faint">{t('note')}{audit.pending > 0 ? ` ${t('pending', { count: audit.pending })}` : ''}</p>
        </div>
    );
}
