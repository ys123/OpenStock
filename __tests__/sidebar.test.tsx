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
        expect(links).toEqual(['/dashboard', '/dashboard', '/watchlist', '/plan', '/ledger', '/performance', '/market', '/stocks/QQQI', '/stocks/SCHD', '/profile']);
        expect(html.indexOf('看盘')).toBeLessThan(html.indexOf('关注中'));
        expect(readFileSync('app/(root)/layout.tsx', 'utf8')).toMatch(/getUserWatchlist/);
    });

    it('shows the empty hint without symbols', () => {
        const html = render([]);
        expect(html).toContain(zh.Sidebar.watchingEmpty);
        expect(html).not.toContain('/stocks/');
    });
});
