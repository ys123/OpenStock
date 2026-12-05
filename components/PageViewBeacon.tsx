'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { recordPageView } from '@/lib/actions/behavior.actions';

// Records each signed-in page load on our own server (behavior_events), for the review page. No third party.
export default function PageViewBeacon() {
    const pathname = usePathname();
    useEffect(() => { if (pathname) recordPageView(pathname).catch(() => {}); }, [pathname]);
    return null;
}
