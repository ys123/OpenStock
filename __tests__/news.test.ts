import { describe, expect, it } from 'vitest';
import { buildTopStories, dedupeStories, fromFinnhub, titleKey, urlKey, MAX_STORIES_PER_SYMBOL } from '@/lib/news';
import type { AlphaiNewsItem } from '@/lib/actions/alphai.helpers';

const NOW = Date.parse('2026-12-04T16:00:00Z');
const sec = (iso: string) => Math.floor(Date.parse(iso) / 1000);

const fh = (id: number, headline: string, url: string, iso = '2026-12-04T12:00:00Z'): RawNewsArticle => ({
    id, headline, url, summary: `${headline} summary`, source: 'Reuters', datetime: sec(iso),
});

const ai = (id: string, title: string, url: string, relevance = 7, iso = '2026-12-04T13:00:00Z'): AlphaiNewsItem => ({
    id, title, url, source: 'Bloomberg', publishedAt: iso, relevance, sentiment: 'positive', impact: 'Supports income', outlets: 2,
});

describe('news keys', () => {
    it('ignores tracking parameters, www and trailing slashes', () => {
        expect(urlKey('https://www.example.com/a/b/?utm_source=x')).toBe(urlKey('https://example.com/a/b'));
    });
    it('ignores case and punctuation in titles', () => {
        expect(titleKey('JEPQ: Pays $0.50!')).toBe(titleKey('jepq pays 0 50'));
    });
});

describe('fromFinnhub', () => {
    it('rejects non-http urls and missing headlines', () => {
        expect(fromFinnhub(fh(1, 'X', 'javascript:alert(1)'))).toBeNull();
        expect(fromFinnhub({ id: 2, url: 'https://a.com/x' })).toBeNull();
    });
    it('converts seconds to milliseconds', () => {
        expect(fromFinnhub(fh(1, 'X', 'https://a.com/x'))?.publishedAt).toBe(Date.parse('2026-12-04T12:00:00Z'));
    });
});

describe('dedupeStories', () => {
    it('keeps the first of two copies of the same story', () => {
        const a = fromFinnhub(fh(1, 'Fed holds rates', 'https://a.com/1'))!;
        const b = fromFinnhub(fh(2, 'Fed Holds Rates.', 'https://b.com/2'))!;
        expect(dedupeStories([a, b])).toEqual([a]);
    });
});

describe('buildTopStories', () => {
    it('prefers AlphAI per symbol, falls back to Finnhub, and caps stories per symbol', () => {
        const res = buildTopStories([
            { symbol: 'JEPQ', alphai: [ai('1', 'JEPQ raises payout', 'https://x.com/1')], finnhub: [fh(9, 'ignored', 'https://y.com/9')] },
            {
                symbol: 'SCHD', alphai: [], finnhub: [1, 2, 3, 4, 5].map((i) => fh(i, `SCHD story ${i}`, `https://y.com/${i}`, `2026-12-0${i}T10:00:00Z`)),
            },
        ], [], NOW);
        expect(res.watchlist.find((s) => s.symbol === 'JEPQ')?.relevance).toBe(7);
        expect(res.watchlist.some((s) => s.title === 'ignored')).toBe(false);
        expect(res.watchlist.filter((s) => s.symbol === 'SCHD')).toHaveLength(MAX_STORIES_PER_SYMBOL);
        // newest first overall
        const times = res.watchlist.map((s) => s.publishedAt ?? 0);
        expect([...times].sort((a, b) => b - a)).toEqual(times);
    });

    it('drops stale watchlist stories and market headlines already shown for the watchlist', () => {
        const res = buildTopStories(
            [{ symbol: 'QQQ', alphai: [], finnhub: [fh(1, 'Old news', 'https://a.com/old', '2026-11-01T00:00:00Z'), fh(2, 'Nasdaq rallies', 'https://a.com/n')] }],
            [fh(3, 'Nasdaq rallies', 'https://www.a.com/n?ref=feed'), fh(4, 'Oil slips', 'https://b.com/oil')],
            NOW,
        );
        expect(res.watchlist.map((s) => s.title)).toEqual(['Nasdaq rallies']);
        expect(res.market.map((s) => s.title)).toEqual(['Oil slips']);
        expect(res.market[0].symbol).toBeUndefined();
    });
});
