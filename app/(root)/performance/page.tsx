import { getTranslations } from 'next-intl/server';
import Panel from '@/components/Panel';
import { MIN_EDGE, MIN_WEEKS } from '@/lib/shadow/gates';
import { getShadowProgress } from '@/lib/shadow/store';
import { SHADOW_TESTS } from '@/lib/shadow/signals';

export async function generateMetadata() {
    const t = await getTranslations('Performance');
    return { title: `${t('title')} | OpenStock` };
}

const pct = (x: number | null, digits = 2) => (x === null ? '—' : `${x > 0 ? '+' : ''}${(x * 100).toFixed(digits)}%`);

// Review page. T9: shadow signals and their pre-registered gates. A signal's suggested price is not shown until it passes.
export default async function PerformancePage() {
    const t = await getTranslations('Performance');
    const progress = await getShadowProgress().catch(() => []);
    return (
        <div className="mx-auto flex w-full max-w-[900px] flex-col gap-3">
            <Panel title={t('shadowTitle')} sub={t('shadowSub', { weeks: MIN_WEEKS, edge: (MIN_EDGE * 100).toFixed(1), tests: SHADOW_TESTS })}>
                {progress.length === 0 ? <p className="p-4 text-[13px] text-faint">{t('shadowNone')}</p> : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px] text-[13px] tabular-nums">
                            <thead className="text-[12px] text-faint">
                                <tr>
                                    <th className="px-3.5 py-2 text-start font-medium">{t('signal')}</th>
                                    <th className="px-3.5 py-2 text-end font-medium">{t('weeks')}</th>
                                    <th className="px-3.5 py-2 text-end font-medium">{t('meanEdge')}</th>
                                    <th className="px-3.5 py-2 text-end font-medium">{t('tValue')}</th>
                                    <th className="px-3.5 py-2 text-start font-medium">{t('status')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {progress.map((p) => (
                                    <tr key={`${p.signal}-${p.symbol}`} className="border-t border-line align-top">
                                        <td className="px-3.5 py-2.5">
                                            <b>{t(`signals.${p.signal}`)}</b> <span className="mono text-faint">{p.symbol}</span>
                                            <div className="text-[12px] text-faint">{t(`signalHelp.${p.signal}`)}</div>
                                        </td>
                                        <td className="px-3.5 py-2.5 text-end">{p.weeks} / {MIN_WEEKS}{p.pending > 0 && <div className="text-[12px] text-faint">{t('pending', { count: p.pending })}</div>}</td>
                                        <td className="px-3.5 py-2.5 text-end">{pct(p.meanEdge, 3)}</td>
                                        <td className="px-3.5 py-2.5 text-end">{p.t === null ? '—' : p.t.toFixed(2)}<div className="text-[12px] text-faint">{t('tNeeded', { t: p.tNeeded.toFixed(2) })}</div></td>
                                        <td className="px-3.5 py-2.5">
                                            <span className={p.status === 'passed' ? 'text-up' : p.status === 'failing' ? 'text-down' : 'text-faint'}>{t(`statuses.${p.status}`)}</span>
                                            {p.suggestion && (
                                                <div className="text-[12px]">
                                                    {t('suggestion', { date: p.suggestion.buyDate, limits: p.suggestion.ladder.map((l) => `$${(l.limitCents / 100).toFixed(2)} × ${Math.round(l.weight * 100)}%`).join(' · ') })}
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                <p className="px-3.5 pb-3 text-[12px] text-faint">{t('shadowNote')}</p>
            </Panel>
        </div>
    );
}
