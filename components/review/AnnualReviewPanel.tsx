import { getTranslations } from 'next-intl/server';
import Panel from '@/components/Panel';
import type { AnnualReview, Scope } from '@/lib/review/annual';

const pct = (x: number | null | undefined) => (x == null ? '—' : `${x > 0 ? '+' : ''}${(x * 100).toFixed(2)}%`);
const pp = (x: number | null | undefined) => (x == null ? '—' : `${x > 0 ? '+' : ''}${(x * 100).toFixed(2)}`);
const signed = (c: number | null | undefined) => (c == null ? '—' : `${c > 0 ? '+' : c < 0 ? '−' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const money = (c: number | null) => (c === null ? '—' : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

// /performance → "Each year" (R37): XIRR per account and together, money in, year-end value, distributions after
// withholding, sells with their reasons, reminders. Formulas: lib/review/annual.ts, lib/review/xirr.ts.
export default async function AnnualReviewPanel({ review }: { review: AnnualReview | null }) {
    const t = await getTranslations('Performance');
    const scopes: Scope[] = ['schwab', 'ibkr', 'all'];
    const years = review?.years ?? [];
    const shadow = !!review?.hasStocks;
    return (
        <Panel title={t('yearTitle')} sub={t('yearSub', { date: review?.valuationDate ?? '—' })}>
            {years.length === 0 ? <p className="p-4 text-[13px] text-faint">{t('yearNone')}</p> : (
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-[13px] tabular-nums" data-annual-review>
                        <thead className="text-[12px] text-faint">
                            <tr>
                                <th className="px-3.5 py-2 text-start font-medium">{t('year')}</th>
                                {scopes.map((s) => <th key={s} className="px-3.5 py-2 text-end font-medium">{t('yearXirr', { scope: t(`scopes.${s}`) })}</th>)}
                                <th className="px-3.5 py-2 text-end font-medium">{t('yearDeposits')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('yearEnd')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('yearDistributions')}</th>
                                <th className="px-3.5 py-2 text-start font-medium">{t('yearSells')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('yearReminders')}</th>
                                {shadow && <th className="px-3.5 py-2 text-end font-medium">{t('shadowValueDiff')}</th>}
                                {shadow && <th className="px-3.5 py-2 text-end font-medium">{t('shadowXirrDiff')}</th>}
                            </tr>
                            <tr className="border-t border-line font-semibold" data-since-open>
                                <td className="px-3.5 py-2">{t('sinceOpen')}</td>
                                {scopes.map((s) => <td key={s} className="px-3.5 py-2 text-end">{pct(review?.sinceOpen[s]?.xirr)}</td>)}
                                <td className="px-3.5 py-2" colSpan={5} />
                                {shadow && <td className="px-3.5 py-2 text-end">{signed(review?.sinceOpenShadow?.valueDiffCents)}</td>}
                                {shadow && <td className="px-3.5 py-2 text-end">{pp(review?.sinceOpenShadow?.xirrDiff)}</td>}
                            </tr>
                        </thead>
                        <tbody>
                            {years.map((y) => (
                                <tr key={y.year} className="border-t border-line align-top" data-year={y.year}>
                                    <td className="px-3.5 py-2">{y.year}{y.ytd && <div className="text-[11.5px] text-faint">{t('ytd')}</div>}</td>
                                    {scopes.map((s) => <td key={s} className="px-3.5 py-2 text-end">{pct(y.xirr[s])}</td>)}
                                    <td className="px-3.5 py-2 text-end">{money(y.depositsCents)}</td>
                                    <td className="px-3.5 py-2 text-end">{money(y.endValueCents)}</td>
                                    <td className="px-3.5 py-2 text-end">{money(y.distributionsNetCents)}</td>
                                    <td className="px-3.5 py-2">
                                        {y.sells.length === 0 ? <span className="text-faint">0</span> : (
                                            <>
                                                {y.sells.length}
                                                <ul className="text-[11.5px] text-faint">
                                                    {y.sells.map((s, i) => <li key={i} dir="auto">{s.date} <span className="mono">{s.symbol}</span> × {s.qty}{s.reason ? `：${s.reason}` : ''}</li>)}
                                                </ul>
                                            </>
                                        )}
                                    </td>
                                    <td className="px-3.5 py-2 text-end">{y.reminders}</td>
                                    {shadow && <td className="px-3.5 py-2 text-end" data-shadow-diff>{signed(y.shadow?.valueDiffCents)}</td>}
                                    {shadow && <td className="px-3.5 py-2 text-end">{pp(y.shadow?.xirrDiff)}</td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {years.length > 0 && (
                <p className="px-3.5 pt-2 text-[12px] text-faint" data-shadow-note>{shadow ? t('shadowHow') : t('shadowSame')}</p>
            )}
            <p className="px-3.5 pb-3 pt-2 text-[11.5px] text-faint">{t('yearHow')}</p>
        </Panel>
    );
}
