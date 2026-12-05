'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { proposePolicy, type PolicyState } from '@/lib/actions/policy.actions';
import { DEFAULT_POLICY, FULL_WEIGHT, MAX_COOLING_DAYS, MAX_SINGLE_STOCK_LIMIT, MIN_SINGLE_STOCK_LIMIT, type PolicySettings } from '@/lib/policy';
import { ETF_BASKET } from '@/lib/etf/basket';
import { cn } from '@/lib/utils';

// Investment policy (T11): the plan's settings as numbered versions. A change needs a reason and takes effect after
// the cooling-off period of the version in force; the old rules apply until then.
export default function PolicyCard({ state }: { state: PolicyState }) {
    const t = useTranslations('PolicyCard');
    const locale = useLocale();
    const router = useRouter();
    const base = state.versions.at(-1)?.settings ?? DEFAULT_POLICY;
    const [draft, setDraft] = useState<PolicySettings>(base);
    const [reason, setReason] = useState('');
    const [pending, start] = useTransition();
    const when = (iso: string) => new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const describe = (s: PolicySettings) => `${t('summary', { symbol: s.symbol, orderType: t(`orderTypes.${s.orderType}`), shares: t(`shareModes.${s.shares}`), days: s.coolingDays })} · ${t('summaryMore', {
        limit: +(s.singleStockLimit * 100).toFixed(2),
        targets: s.etfTargets.map((x) => `${x.symbol} ${+(x.weight / 100).toFixed(2)}%`).join(' / '),
    })}`;
    const weightOf = (symbol: string) => draft.etfTargets.find((x) => x.symbol === symbol)?.weight ?? 0;
    const setWeight = (symbol: string, pct: string) => {
        const bps = Math.max(0, Math.min(FULL_WEIGHT, Math.round((Number(pct) || 0) * 100)));
        const others = draft.etfTargets.filter((x) => x.symbol !== symbol);
        setDraft({ ...draft, etfTargets: ETF_BASKET.map((s) => (s === symbol ? { symbol, weight: bps } : others.find((x) => x.symbol === s) ?? { symbol: s, weight: 0 })) });
    };
    const weightSum = draft.etfTargets.reduce((sum, x) => sum + x.weight, 0);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        start(async () => {
            const res = await proposePolicy(draft, reason).catch(() => null);
            if (!res) return void toast.error(t('errors.failed'));
            if (!res.ok) return void toast.error(t(`errors.${res.error}`));
            toast.success(Date.parse(res.version.effectiveAt) <= Date.now() ? t('savedNow', { version: res.version.version }) : t('savedLater', { version: res.version.version, date: when(res.version.effectiveAt) }));
            setReason('');
            router.refresh();
        });
    };

    const pick = <K extends keyof PolicySettings>(key: K, value: PolicySettings[K], label: string) => (
        <button key={String(value)} type="button" className={cn('btn btn-ghost h-8', draft[key] === value && 'is-on')} onClick={() => setDraft({ ...draft, [key]: value })}>{label}</button>
    );

    return (
        <div className="flex flex-col gap-3 p-4 text-[13px]">
            <div className="flex flex-col gap-1">
                <p>{state.current ? t('current', { version: state.current.version, summary: describe(state.current.settings) }) : t('none')}</p>
                {state.pending.map((p) => (
                    <p key={p.version} className="text-down">{t('pending', { version: p.version, date: when(p.effectiveAt), summary: describe(p.settings) })}</p>
                ))}
            </div>
            <form onSubmit={submit} className="flex flex-col gap-3 border-t border-line pt-3">
                <div className="flex flex-wrap items-center gap-1.5"><span className="w-28 text-faint">{t('symbol')}</span>{ETF_BASKET.map((s) => pick('symbol', s, s))}</div>
                <div className="flex flex-wrap items-center gap-1.5"><span className="w-28 text-faint">{t('orderType')}</span>{pick('orderType', 'single', t('orderTypes.single'))}{pick('orderType', 'ladder', t('orderTypes.ladder'))}</div>
                <div className="flex flex-wrap items-center gap-1.5"><span className="w-28 text-faint">{t('shares')}</span>{pick('shares', 'whole', t('shareModes.whole'))}{pick('shares', 'frac', t('shareModes.frac'))}</div>
                <label className="flex flex-wrap items-center gap-1.5">
                    <span className="w-28 text-faint">{t('coolingDays')}</span>
                    <input type="number" min={0} max={MAX_COOLING_DAYS} step={1} className="num h-8 w-20 rounded-md border border-input bg-transparent px-2"
                        value={draft.coolingDays} onChange={(e) => setDraft({ ...draft, coolingDays: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
                </label>
                <label className="flex flex-wrap items-center gap-1.5">
                    <span className="w-28 text-faint">{t('singleStockLimit')}</span>
                    <input type="number" min={MIN_SINGLE_STOCK_LIMIT * 100} max={MAX_SINGLE_STOCK_LIMIT * 100} step={0.5} className="num h-8 w-20 rounded-md border border-input bg-transparent px-2"
                        value={+(draft.singleStockLimit * 100).toFixed(2)} onChange={(e) => setDraft({ ...draft, singleStockLimit: (Number(e.target.value) || 0) / 100 })} />
                    <span className="text-faint">%</span>
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-28 text-faint">{t('etfTargets')}</span>
                    {ETF_BASKET.map((s) => (
                        <label key={s} className="flex items-center gap-1">
                            <span className="mono">{s}</span>
                            <input type="number" min={0} max={100} step={0.01} className="num h-8 w-20 rounded-md border border-input bg-transparent px-2"
                                value={+(weightOf(s) / 100).toFixed(2)} onChange={(e) => setWeight(s, e.target.value)} />
                        </label>
                    ))}
                    <span className={cn('num', weightSum === FULL_WEIGHT ? 'text-faint' : 'text-down')}>{t('weightSum', { sum: +(weightSum / 100).toFixed(2) })}</span>
                </div>
                <label className="flex flex-col gap-1">
                    <span className="text-faint">{t('reason')}</span>
                    <textarea required minLength={3} maxLength={1000} rows={2} className="rounded-md border border-input bg-transparent px-3 py-2" value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <p className="text-[12px] text-faint">{state.versions.length ? t('coolingNote', { days: state.current?.settings.coolingDays ?? DEFAULT_POLICY.coolingDays }) : t('firstNote')}</p>
                <button type="submit" className="btn btn-primary self-start" disabled={pending || reason.trim().length < 3 || weightSum !== FULL_WEIGHT}>{t('save')}</button>
            </form>
        </div>
    );
}
