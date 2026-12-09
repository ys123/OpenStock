'use client';

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { openSearchForWatch } from '@/components/SearchCommand';

// R30: the shell's one search palette, opened so that a result goes to the stock page's watch view
export default function MarketSearch() {
    const t = useTranslations('Market');
    return (
        <button type="button" onClick={openSearchForWatch} className="btn btn-ghost h-9 gap-2 px-3" data-market-search>
            <Search className="size-4" /> {t('search')}
        </button>
    );
}
