import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// Security headers on every response (R35). Everything the browser loads comes from this origin (fonts are self-hosted
// by next/font, charts draw on canvas, live prices arrive over /api/quotes/stream), except the company logos Finnhub's
// profile2 returns: plain <img> tags on the watchlist and stock header pointing at FINNHUB_LOGO_HOST. Next.js and next-themes put inline
// scripts and styles in the page, hence 'unsafe-inline'; the dev server also needs 'unsafe-eval' for fast refresh.
const isDev = process.env.NODE_ENV === 'development';
export const FINNHUB_LOGO_HOST = 'https://static2.finnhub.io';
export const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${FINNHUB_LOGO_HOST}`,
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? ' ws:' : ''}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
].join('; ');

export const SECURITY_HEADERS = [
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'same-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
];

// R53: the version and commit /guide shows, fixed at build time. GIT_SHA comes from CI (the Docker build has no .git);
// otherwise git, otherwise "dev".
const appVersion = (JSON.parse(readFileSync("./package.json", "utf8")) as { version: string }).version;
const gitSha = (() => {
    if (process.env.GIT_SHA && process.env.GIT_SHA !== 'dev') return process.env.GIT_SHA.slice(0, 7);
    try { return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'; } catch { return 'dev'; }
})();

const nextConfig: NextConfig = {
    devIndicators: false,
    env: { APP_VERSION: appVersion, GIT_SHA: gitSha },
    async headers() {
        return [{ source: '/:path*', headers: SECURITY_HEADERS }];
    },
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
