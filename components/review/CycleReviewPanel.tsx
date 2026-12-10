import { getTranslations } from 'next-intl/server';
import Panel from '@/components/Panel';
import { LADDER_MIN_WEEKS } from '@/lib/review/cycle';
import type { CycleReview } from '@/lib/review/store';

const usd = (x: number | null) => (x === null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}$${Math.abs(x).toFixed(2)}`);
const price = (x: number | null) => (x === null ? '—' : x.toFixed(2));

// /performance → "Each cycle" (R36): one row per cycle, account and symbol, newest first. Sums and means of the finished
// cycles sit under the header. Formulas: lib/review/cycle.ts (requirements §10).
export default async function CycleReviewPanel({ review }: { review: CycleReview | null }) {
    const t = await getTranslations('Performance');
    const rows = review?.rows ?? [];
    const totals = review?.totals;
    return (
        <Panel title={t('cycleTitle')} sub={t('cycleSub')}>
            {rows.length === 0 ? <p className="p-4 text-[13px] text-faint">{t('cycleNone')}</p> : (
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-[13px] tabular-nums" data-cycle-review>
                        <thead className="text-[12px] text-faint">
                            <tr>
                                <th className="px-3.5 py-2 text-start font-medium">{t('cycle')}</th>
                                <th className="px-3.5 py-2 text-start font-medium">{t('cycleSymbol')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('cycleBuys')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('cycleA')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('cycleB')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('cycleTiming')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('cycleSplit')}</th>
                                <th className="px-3.5 py-2 text-end font-medium">{t('cycleFees')}</th>
                            </tr>
                            {totals && totals.cycles > 0 && (
                                <tr className="border-t border-line font-semibold" data-cycle-totals>
                                    <td className="px-3.5 py-2" colSpan={5}>{t('cycleTotals', { count: totals.cycles })}</td>
                                    <td className="px-3.5 py-2 text-end">{usd(totals.timingUsd)}<div className="text-[11.5px] font-normal text-faint">{t('cycleMean', { value: usd(totals.meanTimingUsd) })}</div></td>
                                    <td className="px-3.5 py-2 text-end">{usd(totals.splitVsLumpUsd)}<div className="text-[11.5px] font-normal text-faint">{t('cycleMean', { value: usd(totals.meanSplitVsLumpUsd) })}</div></td>
                                    <td className="px-3.5 py-2 text-end">${(totals.feesCents / 100).toFixed(2)}</td>
                                </tr>
                            )}
                        </thead>
                        <tbody>
                            {rows.map((r) => (
                                <tr key={`${r.key}-${r.account}-${r.symbol}`} className="border-t border-line align-top" data-cycle-row={r.key} data-status={r.status}>
                                    <td className="px-3.5 py-2">{r.key}<div className="text-[11.5px] text-faint">{r.d1} – {r.next}</div></td>
                                    <td className="px-3.5 py-2"><b className="mono">{r.symbol}</b> <span className="text-[12px] text-faint">{t(`accounts.${r.account}`)}</span></td>
                                    <td className="px-3.5 py-2 text-end">{r.buys}{r.offPlan > 0 && <div className="text-[11.5px] text-down">{t('cycleOffPlan', { count: r.offPlan })}</div>}</td>
                                    <td className="px-3.5 py-2 text-end">{price(r.avgA)}</td>
                                    {r.status === 'done' ? (
                                        <>
                                            <td className="px-3.5 py-2 text-end">{price(r.avgB)}</td>
                                            <td className="px-3.5 py-2 text-end">{usd(r.timingUsd)}</td>
                                            <td className="px-3.5 py-2 text-end">{usd(r.splitVsLumpUsd)}</td>
                                        </>
                                    ) : (
                                        <td className="px-3.5 py-2 text-end text-faint" colSpan={3}>{t(r.status === 'running' ? 'cycleRunning' : 'cycleIncomplete')}</td>
                                    )}
                                    <td className="px-3.5 py-2 text-end">${(r.feesCents / 100).toFixed(2)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {review?.ladder && (
                <p className="px-3.5 pt-2 text-[12px] text-faint" data-ladder-review>
                    {review.ladder.enough && review.ladder.meanDiffPct !== null
                        ? t('ladderResult', { weeks: review.ladder.weeks.length, diff: `${review.ladder.meanDiffPct > 0 ? '+' : ''}${(review.ladder.meanDiffPct * 100).toFixed(2)}%` })
                        : t('ladderTooFew', { weeks: review.ladder.weeks.length, min: LADDER_MIN_WEEKS })}
                </p>
            )}
            <p className="px-3.5 pb-3 pt-2 text-[12px] text-faint" data-below-note>
                {t('cycleBelowNote', { rate: Math.round((review?.touch21?.rate ?? 0.8) * 100), symbol: review?.touch21?.symbol ?? 'QQQ' })}
            </p>
            <p className="px-3.5 pb-3 text-[11.5px] text-faint">{t('cycleHow')}</p>
        </Panel>
    );
}
