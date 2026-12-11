import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/plugin', () => ({ default: () => (c: unknown) => c }));

import nextConfig, { CONTENT_SECURITY_POLICY } from '@/next.config';

describe('security headers (R35, B109)', () => {
    it('every path gets the five headers', async () => {
        const rules = await nextConfig.headers!();
        expect(rules).toHaveLength(1);
        expect(rules[0].source).toBe('/:path*');
        const keys = Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]));
        expect(keys['X-Frame-Options']).toBe('DENY');
        expect(keys['X-Content-Type-Options']).toBe('nosniff');
        expect(keys['Referrer-Policy']).toBe('same-origin');
        expect(keys['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
        expect(keys['Content-Security-Policy']).toBe(CONTENT_SECURITY_POLICY);
    });

    it("the CSP keeps everything on this origin", () => {
        expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
        expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
        expect(CONTENT_SECURITY_POLICY).toContain("img-src 'self' data:");
        expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:/);
    });
});
