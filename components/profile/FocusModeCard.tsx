'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { setFocusMode } from '@/lib/actions/behavior.actions';
import { cn } from '@/lib/utils';

// Focus mode (T10): hides live prices on the watchlist and stock pages, leaving the order card.
export default function FocusModeCard({ initial }: { initial: boolean }) {
    const t = useTranslations('FocusMode');
    const router = useRouter();
    const [on, setOn] = useState(initial);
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
        <div className="flex items-start justify-between gap-4 p-4 text-[13px]">
            <p className="text-faint">{t('help')}</p>
            <button type="button" role="switch" aria-checked={on} aria-label={t('label')} disabled={pending} onClick={flip}
                className={cn('btn h-8 shrink-0', on ? 'btn-primary' : 'btn-ghost')}>
                {on ? t('on') : t('off')}
            </button>
        </div>
    );
}
