import { readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/plan', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/image', () => ({ default: (p: { alt: string }) => <span>{p.alt}</span> }));
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => <span>lang</span> }));
vi.mock('@/lib/actions/auth.actions', () => ({ signOut: vi.fn() }));

import Sidebar, { NAV } from '@/components/shell/Sidebar';

const zh = JSON.parse(readFileSync('messages/zh.json', 'utf8'));
const user = { id: 'u', name: 'R', email: 'r@example.com' } as User;
const render = (watchlist: { symbol: string; company: string }[]) => renderToString(
    <NextIntlClientProvider locale="zh" messages={zh}>
        <Sidebar user={user} watchlist={watchlist} />
    </NextIntlClientProvider>,
);

describe('sidebar (pre-R20 layout restored, 看盘 above Watching)', () => {
    it('has search, the places with 看盘 last, then the Watching list', () => {
        expect(NAV.map((n) => n.href)).toEqual(['/dashboard', '/watchlist', '/plan', '/ledger', '/performance', '/market']);
        const html = render([{ symbol: 'QQQI', company: 'NEOS Nasdaq-100 High Income ETF' }, { symbol: 'SCHD', company: 'SCHD' }]);
        expect(html).toContain('搜索股票');
        const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
        expect(links).toEqual(['/dashboard', '/dashboard', '/watchlist', '/plan', '/ledger', '/performance', '/market', '/stocks/QQQI', '/stocks/SCHD', '/guide', '/profile']);
        expect(html.indexOf('看盘')).toBeLessThan(html.indexOf('关注中'));
        expect(readFileSync('app/(root)/layout.tsx', 'utf8')).toMatch(/getUserWatchlist/);
    });

    it('B182: the user guide link sits right under the language switch and opens /guide in a new tab', () => {
        const html = render([]);
        const lang = html.indexOf('<span>lang</span>');
        const link = html.match(/<a[^>]*data-guide-link[^>]*>/)?.[0] ?? '';
        expect(lang).toBeGreaterThan(0);
        expect(html.indexOf('data-guide-link')).toBeGreaterThan(lang);
        // nothing between the switch and the link
        expect(html.slice(lang + '<span>lang</span>'.length, html.indexOf('<a', lang))).toBe('');
        expect(link).toContain('href="/guide"');
        expect(link).toContain('target="_blank"');
        expect(link).toContain('rel="noopener"');
        // the style of upstream's RESOURCES links: side-item h-8, icon + label
        expect(link).toMatch(/class="side-item h-8"/);
        expect(html).toContain(zh.Sidebar.guide);
        expect(html).toMatch(/data-guide-link[^>]*>\s*<svg[^>]*lucide-book-open/);
    });

    it('shows the empty hint without symbols', () => {
        const html = render([]);
        expect(html).toContain(zh.Sidebar.watchingEmpty);
        expect(html).not.toContain('/stocks/');
    });
});
