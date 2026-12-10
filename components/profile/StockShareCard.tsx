'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { setStockShareTarget } from '@/lib/actions/reminders.actions';

// R39: the reference stock share for the /plan reminder. Optional; a preference, so it applies at once (no cooling-off).
export default function StockShareCard({ initial }: { initial: number | null }) {
    const t = useTranslations('StockShare');
    const router = useRouter();
    const start0 = initial === null ? '' : String(Math.round(initial * 100));
    const [value, setValue] = useState(start0);
    const [pending, start] = useTransition();
    const save = (raw: string) => start(async () => {
        try {
            const res = await setStockShareTarget(raw.trim() === '' ? null : Number(raw));
            if (!res.ok) return void toast.error(t('invalid'));
            toast.success(t('saved'));
            router.refresh();
        } catch {
            toast.error(t('failed'));
        }
    });
    return (
        <form id="stock-share" className="flex flex-col gap-2 border-t border-border p-4 text-[13px]" onSubmit={(e) => { e.preventDefault(); save(value); }}>
            <p className="text-faint">{t('help')}</p>
            <div className="flex items-center gap-2">
                <label htmlFor="stock-share-target">{t('label')}</label>
                <input id="stock-share-target" type="number" min={1} max={99} step={1} value={value} onChange={(e) => setValue(e.target.value)}
                    className="num h-8 w-20 rounded-md border border-input bg-transparent px-2" />
                <button type="submit" className="btn btn-primary h-8" disabled={pending || value === start0}>{t('save')}</button>
                {initial !== null && <button type="button" className="btn btn-ghost h-8" disabled={pending} onClick={() => { setValue(''); save(''); }}>{t('clear')}</button>}
            </div>
        </form>
    );
}
