import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
    devIndicators: false,
    // The Docker image runs .next/standalone/server.js with only the node_modules it traced (R33)
    output: 'standalone',
    // The only next/image files are two small local logos: serve them as they are, so the image needs no sharp
    // (its native binaries were ~37 MB of the standalone output).
    images: { unoptimized: true },
    // Traced but never loaded at runtime (typescript: next.config.ts loading at build time only)
    outputFileTracingExcludes: {
        '*': ['node_modules/@img/**', 'node_modules/sharp/**', 'node_modules/typescript/**'],
    },
    turbopack: {
        root: process.cwd(),
    },
    // No remote images: every next/image src is a local file. Allowing a public upload host here (i.ibb.co was)
    // lets anyone feed files to the image optimizer on self-hosted servers.
    // Ledger uploads go through server actions: a Schwab History CSV (up to 2 MB) and a year of IBKR Flex XML (up to
    // 8 MB, R10). The default limit is 1 MB.
    experimental: {
        serverActions: { bodySizeLimit: '9mb' },
    },
};

export default withNextIntl(nextConfig);
