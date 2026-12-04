import type { AlphaiNewsItem, AlphaiSentiment } from '@/lib/actions/alphai.helpers';

// One row of the Overview's Top stories, from AlphAI (scored) or Finnhub (plain).
export interface Story {
    id: string;
    title: string;
    url: string;
    source: string;
    /** Milliseconds since the epoch */
    publishedAt: number | null;
    /** Watchlist symbol the story was fetched for; absent for market headlines */
    symbol?: string;
    summary?: string;
    /** AlphAI 1-10 relevance score */
    relevance?: number;
    sentiment?: AlphaiSentiment | null;
    impact?: string | null;
    outlets?: number;
}

export interface TopStories {
    watchlist: Story[];
    market: Story[];
}

export const MAX_WATCHLIST_STORIES = 10;
export const MAX_STORIES_PER_SYMBOL = 3;
export const MAX_MARKET_STORIES = 12;
// Watchlist stories older than this are dropped: an ETF with little coverage shouldn't show last month's piece.
export const WATCHLIST_MAX_AGE_MS = 7 * 24 * 3600_000;

const MAX_SUMMARY_LENGTH = 220;

function safeHttpUrl(value: unknown): string | null {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        const url = new URL(value.trim());
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
    } catch {
        return null;
    }
}

export function fromFinnhub(article: RawNewsArticle, symbol?: string): Story | null {
    const title = article.headline?.trim();
    const url = safeHttpUrl(article.url);
    if (!title || !url) return null;
    const summary = article.summary?.trim();
    return {
        id: `fh-${article.id ?? url}`,
        title,
        url,
        source: article.source?.trim() || new URL(url).hostname.replace(/^www\./, ''),
        publishedAt: typeof article.datetime === 'number' && article.datetime > 0 ? article.datetime * 1000 : null,
        ...(symbol ? { symbol } : {}),
        ...(summary && summary !== title
            ? { summary: summary.length > MAX_SUMMARY_LENGTH ? `${summary.slice(0, MAX_SUMMARY_LENGTH - 1).trimEnd()}…` : summary }
            : {}),
    };
}

export function fromAlphai(item: AlphaiNewsItem, symbol: string): Story {
    const published = item.publishedAt ? Date.parse(item.publishedAt) : NaN;
    return {
        id: `ai-${item.id}`,
        title: item.title,
        url: item.url,
        source: item.source,
        publishedAt: Number.isNaN(published) ? null : published,
        symbol,
        relevance: item.relevance,
        sentiment: item.sentiment,
        impact: item.impact,
        outlets: item.outlets,
    };
}

// Same article from two feeds (or reprinted by two outlets) differs in tracking parameters and punctuation.
export function urlKey(url: string): string {
    try {
        const u = new URL(url);
        return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`.toLowerCase();
    } catch {
        return url.toLowerCase();
    }
}

export function titleKey(title: string): string {
    return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 90);
}

// Keeps the first occurrence, so callers pass the better source (scored AlphAI rows) first.
export function dedupeStories(stories: Story[], seen: Set<string> = new Set()): Story[] {
    const out: Story[] = [];
    for (const story of stories) {
        const keys = [urlKey(story.url), `t:${titleKey(story.title)}`];
        if (keys.some((k) => seen.has(k))) continue;
        keys.forEach((k) => seen.add(k));
        out.push(story);
    }
    return out;
}

const byNewest = (a: Story, b: Story) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0);

/**
 * Watchlist stories: per symbol, AlphAI's scored rows when it had any, else Finnhub company news.
 * At most MAX_STORIES_PER_SYMBOL per symbol so one busy ticker can't crowd out the rest, newest first overall.
 */
export function buildTopStories(
    perSymbol: { symbol: string; alphai: AlphaiNewsItem[]; finnhub: RawNewsArticle[] }[],
    market: RawNewsArticle[],
    now = Date.now(),
): TopStories {
    const seen = new Set<string>();
    const watch: Story[] = [];
    for (const { symbol, alphai, finnhub } of perSymbol) {
        const candidates = alphai.length
            ? alphai.map((item) => fromAlphai(item, symbol))
            : finnhub.map((a) => fromFinnhub(a, symbol)).filter((s): s is Story => s !== null).sort(byNewest);
        const fresh = candidates.filter((s) => s.publishedAt === null || now - s.publishedAt <= WATCHLIST_MAX_AGE_MS);
        watch.push(...dedupeStories(fresh, seen).slice(0, MAX_STORIES_PER_SYMBOL));
    }
    const watchlist = watch.sort(byNewest).slice(0, MAX_WATCHLIST_STORIES);

    // Market headlines skip anything already listed for the watchlist
    const shown = new Set<string>();
    dedupeStories(watchlist, shown);
    const headlines = market.map((a) => fromFinnhub(a)).filter((s): s is Story => s !== null).sort(byNewest);
    return { watchlist, market: dedupeStories(headlines, shown).slice(0, MAX_MARKET_STORIES) };
}
