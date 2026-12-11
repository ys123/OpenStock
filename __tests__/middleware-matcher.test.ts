import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('better-auth/cookies', () => ({ getSessionCookie: (req: Request) => (req.headers.get('cookie') ? 'x' : null) }));

import { config, middleware } from '@/middleware';
import { NextRequest } from 'next/server';

const pages = readdirSync(new URL('../app/(root)/', import.meta.url), { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name);

describe('middleware (R35)', () => {
    it('every page directory under app/(root)/ is in the matcher', () => {
        expect(pages.length).toBeGreaterThan(5);
        for (const dir of pages) expect(config.matcher).toContain(`/${dir}/:path*`);
    });

    it('B108: /performance without a session goes to /sign-in', async () => {
        const res = await middleware(new NextRequest('http://localhost:3000/performance'));
        expect(res.status).toBe(307);
        expect(res.headers.get('location')).toBe('http://localhost:3000/sign-in');
        const ok = await middleware(new NextRequest('http://localhost:3000/performance', { headers: { cookie: 'better-auth.session_token=x' } }));
        expect(ok.headers.get('location')).toBeNull();
    });

    it('B183: /guide (outside the app shell) needs a session too', async () => {
        expect(config.matcher).toContain('/guide/:path*');
        const res = await middleware(new NextRequest('http://localhost:3000/guide'));
        expect(res.status).toBe(307);
        expect(res.headers.get('location')).toBe('http://localhost:3000/sign-in');
        const ok = await middleware(new NextRequest('http://localhost:3000/guide', { headers: { cookie: 'better-auth.session_token=x' } }));
        expect(ok.headers.get('location')).toBeNull();
    });
});
