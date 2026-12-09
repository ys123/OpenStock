'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { setFocusHidesMarket, setFocusMode } from '@/lib/actions/behavior.actions';
import { cn } from '@/lib/utils';

// Focus mode (T10): hides live prices on the watchlist and stock pages, leaving the order card. R30: optionally the
// watch page (/market) too.
export default function FocusModeCard({ initial, hidesMarket = false }: { initial: boolean; hidesMarket?: boolean }) {
    const t = useTranslations('FocusMode');
    const router = useRouter();
    const [on, setOn] = useState(initial);
    const [market, setMarket] = useState(hidesMarket);
    const flipMarket = () => start(async () => {
        const next = !market;
        try {
            await setFocusHidesMarket(next);
            setMarket(next);
            router.refresh();
        } catch {
            toast.error(t('failed'));
        }
    });
    const [pending, start] = useTransition();
    const flip = () => start(async () => {
        const next = !on;
        try {
            await setFocusMode(next);
            setOn(next);
            toast.success(next ? t('turnedOn') : t('turnedOff'));
            router.refresh();
        } catch {
            toast.error(t('failed'));
        }
    });
    return (
        <div className="flex flex-col gap-3 p-4 text-[13px]">
            <div className="flex items-start justify-between gap-4">
                <p className="text-faint">{t('help')}</p>
                <button type="button" role="switch" aria-checked={on} aria-label={t('label')} disabled={pending} onClick={flip}
                    className={cn('btn h-8 shrink-0', on ? 'btn-primary' : 'btn-ghost')}>
                    {on ? t('on') : t('off')}
                </button>
            </div>
            <div className="flex items-start justify-between gap-4 border-t border-line pt-3">
                <p className="text-faint">{t('hidesMarket')}</p>
                <button type="button" role="switch" aria-checked={market} aria-label={t('hidesMarketLabel')} disabled={pending} onClick={flipMarket}
                    className={cn('btn h-8 shrink-0', market ? 'btn-primary' : 'btn-ghost')}>
                    {market ? t('on') : t('off')}
                </button>
            </div>
        </div>
    );
}
