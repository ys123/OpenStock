import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { formatCompactMoney, type EtfHolding, type EtfProfile } from "@/lib/actions/fundamentals.helpers";
import { cn } from "@/lib/utils";

const TOP_HOLDINGS = 10;

const pct = (value: number, digits = 2) => `${value.toFixed(digits)}%`;

// A weight with a thin bar under the row, scaled to the heaviest row shown
function WeightRow({ holding, scale }: { holding: EtfHolding; scale: number }) {
    const width = scale > 0 ? Math.min(100, (Math.abs(holding.weight) / scale) * 100) : 0;
    return (
        <li className="relative flex items-center gap-3 px-4 py-2">
            <span className="w-14 shrink-0 text-[13px] font-semibold text-foreground">
                {holding.symbol ? (
                    <Link href={`/stocks/${encodeURIComponent(holding.symbol)}`} className="hover:text-brand-ink">{holding.symbol}</Link>
                ) : "—"}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground" title={holding.name}>{holding.name}</span>
            <span className="num shrink-0 text-[13px] font-semibold text-foreground">{pct(holding.weight)}</span>
            <span aria-hidden className="absolute bottom-0 left-4 h-px bg-brand/50" style={{ width: `calc((100% - 2rem) * ${width / 100})` }} />
        </li>
    );
}

// Top holdings, then the option legs (covered-call funds such as QQQI write index calls; a short call shows a
// negative weight), then the cash lines rolled into one figure
export async function EtfHoldingsCard({ profile }: { profile: EtfProfile }) {
    const t = await getTranslations('EtfProfile');
    const top = profile.holdings.slice(0, TOP_HOLDINGS);
    const topWeight = top.reduce((sum, holding) => sum + holding.weight, 0);
    const scale = top[0]?.weight ?? 0;
    const optionsNet = profile.options.reduce((sum, holding) => sum + holding.weight, 0);
    const cash = profile.cash.reduce((sum, holding) => sum + holding.weight, 0);

    if (top.length === 0 && profile.options.length === 0) {
        return <p className="px-4 py-6 text-[13px] text-muted-foreground">{t('noHoldings')}</p>;
    }

    return (
        <div className="flex flex-col">
            {top.length > 0 && (
                <>
                    <div className="flex items-baseline justify-between px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-faint">
                        <span>{t('topHoldings', { count: top.length })}</span>
                        <span className="num">{t('ofFund', { weight: pct(topWeight, 1) })}</span>
                    </div>
                    <ul className="row-list">
                        {top.map((holding, i) => <WeightRow key={`${holding.symbol ?? holding.name}-${i}`} holding={holding} scale={scale} />)}
                    </ul>
                </>
            )}

            {profile.options.length > 0 && (
                <div className="mt-2 border-t border-line">
                    <div className="flex items-baseline justify-between px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-faint">
                        <span>{t('optionLegs')}</span>
                        <span className={cn('num', optionsNet < 0 ? 'text-down' : 'text-up')}>{t('net', { weight: pct(optionsNet) })}</span>
                    </div>
                    <p className="px-4 pb-1 text-[12px] text-faint">{t('optionLegsHint')}</p>
                    <ul className="row-list">
                        {profile.options.map((leg, i) => (
                            <li key={`${leg.name}-${i}`} className="flex items-center gap-3 px-4 py-2">
                                <span className="mono min-w-0 flex-1 truncate text-[12.5px] text-foreground" title={leg.name}>{leg.name}</span>
                                <span className={cn('num shrink-0 text-[13px] font-semibold', leg.weight < 0 ? 'text-down' : 'text-up')}>{pct(leg.weight)}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <p className="mt-auto border-t border-line px-4 py-2.5 text-[12px] text-faint">
                {[
                    t('holdingsCount', { count: profile.holdingsCount }),
                    profile.cash.length > 0 ? t('cash', { weight: pct(cash) }) : null,
                    profile.asOf ? t('asOf', { date: profile.asOf }) : null,
                ].filter(Boolean).join(' · ')}
            </p>
        </div>
    );
}

// Expense ratio, net assets and the other fund facts, then the sector weights as bars out of 100%
export async function EtfFactsCard({ profile }: { profile: EtfProfile }) {
    const [t, locale] = await Promise.all([getTranslations('EtfProfile'), getLocale()]);
    const facts = [
        { label: t('expenseRatio'), value: profile.expenseRatio === null ? '—' : pct(profile.expenseRatio) },
        { label: t('netAssets'), value: formatCompactMoney(profile.netAssets, 'USD', locale) },
        { label: t('inception'), value: profile.inceptionDate ?? '—' },
        profile.turnover !== null ? { label: t('turnover'), value: pct(profile.turnover, 0) } : null,
        profile.leveraged !== null ? { label: t('leveraged'), value: profile.leveraged ? t('yes') : t('no') } : null,
    ].filter((fact): fact is { label: string; value: string } => fact !== null);

    return (
        <div className="flex flex-col">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-t-[14px] bg-line/40">
                {facts.map((fact) => (
                    <div key={fact.label} className="bg-card px-4 py-3">
                        <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-faint">{fact.label}</dt>
                        <dd className="num mt-0.5 text-lg font-semibold text-foreground">{fact.value}</dd>
                    </div>
                ))}
            </dl>
            {profile.sectors.length > 0 && (
                <div className="border-t border-line px-4 py-3">
                    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-faint">{t('sectors')}</h3>
                    <ul className="flex flex-col gap-2">
                        {profile.sectors.map((sector) => (
                            <li key={sector.name} className="text-[13px]">
                                <div className="flex items-baseline justify-between gap-3">
                                    <span className="truncate text-muted-foreground">{sector.name}</span>
                                    <span className="num font-semibold text-foreground">{pct(sector.weight, 1)}</span>
                                </div>
                                <div className="mt-1 h-1.5 rounded-full bg-white/5">
                                    <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, sector.weight)}%` }} />
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
