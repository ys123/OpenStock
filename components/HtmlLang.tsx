'use client';

import { useLayoutEffect } from 'react';

// The root layout stays static, so the per-request layouts set <html lang> once the locale is known; the layout
// effect covers client navigation and the language switch. Both languages read left to right (R23).
export default function HtmlLang({ locale }: { locale: string }) {
    useLayoutEffect(() => {
        const html = document.documentElement;
        html.lang = locale;
        return () => { html.lang = 'en'; };
    }, [locale]);
    return null;
}
