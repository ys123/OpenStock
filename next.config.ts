import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
    devIndicators: false,
    turbopack: {
        root: process.cwd(),
    },
    // No remote images: every next/image src is a local file. Allowing a public upload host here (i.ibb.co was)
    // lets anyone feed files to the image optimizer on self-hosted servers.
    eslint: {
        ignoreDuringBuilds: true,
    },
    typescript: {
        ignoreBuildErrors: true,
    },
    // Ledger uploads go through server actions: a Schwab History CSV (up to 2 MB) and a year of IBKR Flex XML (up to
    // 8 MB, R10). The default limit is 1 MB.
    experimental: {
        serverActions: { bodySizeLimit: '9mb' },
    },
};

export default withNextIntl(nextConfig);
