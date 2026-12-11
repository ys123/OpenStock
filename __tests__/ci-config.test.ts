import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('CI and build gates (R32)', () => {
    it('B100: the build no longer ignores type or lint errors', () => {
        const cfg = read('next.config.ts');
        expect(cfg).not.toMatch(/ignoreBuildErrors/);
        expect(cfg).not.toMatch(/ignoreDuringBuilds/);
    });

    it('CI runs type check, lint, tests and build on pull requests into strip-marketing', () => {
        const ci = read('.github/workflows/ci.yml');
        expect(ci).toMatch(/pull_request:\s*\n\s*branches: \[strip-marketing\]/);
        for (const step of ['npx tsc --noEmit', 'npm run lint', 'npx vitest run', 'npm run build']) expect(ci).toContain(step);
    });

    it('the image is pushed only after the checks job passes', () => {
        const img = read('.github/workflows/docker-image.yml');
        expect(img).toContain('uses: ./.github/workflows/ci.yml');
        expect(img).toMatch(/publish:\s*\n\s*needs: checks/);
    });
});
