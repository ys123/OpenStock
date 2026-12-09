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

describe('sidebar (R20)', () => {
    it('has its places in order (five, plus the watch page from R30) and no list of symbols (B56)', () => {
        expect(NAV.map((n) => n.href)).toEqual(['/dashboard', '/plan', '/ledger', '/performance', '/market', '/watchlist']);
        const html = renderToString(
            <NextIntlClientProvider locale="zh" messages={zh}>
                <Sidebar user={{ id: 'u', name: 'R', email: 'r@example.com' } as User} />
            </NextIntlClientProvider>,
        );
        const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
        expect(links).toEqual(['/dashboard', '/dashboard', '/plan', '/ledger', '/performance', '/market', '/watchlist', '/profile']);
        expect(html).not.toContain('/stocks/');
        expect(html).not.toContain('关注中');
        // the layout no longer reads the watchlist for every page
        expect(readFileSync('app/(root)/layout.tsx', 'utf8')).not.toMatch(/getUserWatchlist/);
    });
});
