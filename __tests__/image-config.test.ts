import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/health/route';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('slim image and memory caps (R33)', () => {
    it('standalone output, runner stage as the node user, health check', () => {
        expect(read('next.config.ts')).toMatch(/output: 'standalone'/);
        const df = read('Dockerfile');
        expect(df).toMatch(/FROM node:22-alpine AS runner/);
        expect(df).toMatch(/^USER node$/m);
        expect(df).toMatch(/CMD \["node", "server.js"\]/);
        expect(df).toMatch(/HEALTHCHECK/);
        // B104: the ops script and its one import are in the image
        expect(df).toContain('/app/scripts/check-tiingo.mjs');
        expect(df).toContain('/app/lib/market/tiingo-check.mjs');
        // R41: the total return check and its module
        expect(df).toContain('/app/scripts/check-total-return.mjs');
        expect(df).toContain('/app/lib/market/total-return-check.mjs');
        // R55: the markup window backtest and its module
        expect(df).toContain('/app/scripts/markup-window-check.mjs');
        expect(df).toContain('/app/lib/review/markup-window-check.mjs');
    });

    it('compose caps both containers and the WiredTiger cache, overridable from .env; the port line is unchanged', () => {
        const c = read('docker-compose.yml');
        expect(c).toContain('mem_limit: ${OPENSTOCK_MEM_LIMIT:-512m}');
        expect(c).toContain('mem_limit: ${MONGO_MEM_LIMIT:-512m}');
        expect(c).toContain('"--wiredTigerCacheSizeGB", "${MONGO_CACHE_GB:-0.25}"');
        expect(c).toContain('--max-old-space-size=384');
        expect(c).toContain('- "3000:3000"');
        const env = read('.env.example');
        for (const k of ['OPENSTOCK_MEM_LIMIT', 'MONGO_MEM_LIMIT', 'MONGO_CACHE_GB']) expect(env).toContain(k);
    });

    it('/api/health answers 200 without the database', async () => {
        const res = GET();
        expect(res.status).toBe(200);
        expect(await res.text()).toBe('ok');
    });
});
