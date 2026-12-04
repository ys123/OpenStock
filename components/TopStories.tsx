import { ArrowUpRight, Newspaper } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { AlphaiSentiment } from '@/lib/actions/alphai.helpers';
import type { Story, TopStories as TopStoriesData } from '@/lib/news';
import { cn } from '@/lib/utils';

const SENTIMENT_CLASS: Record<AlphaiSentiment, string> = {
    positive: 'text-up',
    negative: 'text-down',
    neutral: 'text-muted-foreground',
};

function StoryRow({ story }: { story: Story }) {
    const t = useTranslations('TopStories');
    const ta = useTranslations('AlphaiNews');
    const format = useFormatter();
    return (
        <li>
            <a href={story.url} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-hover/50">
                <span className="mt-0.5 flex w-14 flex-none flex-col items-stretch gap-1">
                    <span className="pill mono justify-center">{story.symbol ?? t('marketTag')}</span>
                    {story.relevance !== undefined && (
                        <span
                            className={cn('pill num justify-center', story.relevance >= 7 && 'font-bold text-foreground')}
                            title={ta('relevanceHint', { score: story.relevance })}
                        >
                            {ta('relevanceValue', { score: story.relevance })}
                        </span>
                    )}
                </span>
                <span className="min-w-0 flex-1">
                    <span dir="auto" className="line-clamp-2 font-semibold text-foreground transition-colors group-hover:text-brand-ink">
                        {story.title}
                    </span>
                    {story.impact ? (
                        <span dir="auto" className="mt-1 line-clamp-2 block text-[12.5px] text-muted-foreground">
                            {story.sentiment && (
                                <span className={cn('font-semibold', SENTIMENT_CLASS[story.sentiment])}>
                                    {ta(`sentiment.${story.sentiment}`)}:{' '}
                                </span>
                            )}
                            <bdi>{story.impact}</bdi>
                        </span>
                    ) : story.summary ? (
                        <span dir="auto" className="mt-1 line-clamp-2 block text-[12.5px] text-muted-foreground">{story.summary}</span>
                    ) : null}
                    <span className="mt-1 block truncate text-[12px] text-faint">
                        {story.source}
                        {story.publishedAt ? ` · ${format.relativeTime(story.publishedAt)}` : ''}
                        {story.outlets && story.outlets > 1 ? ` · ${ta('outlets', { count: story.outlets })}` : ''}
                    </span>
                </span>
                <ArrowUpRight className="mt-1 size-4 flex-none text-faint opacity-0 transition-opacity group-hover:opacity-100" />
            </a>
        </li>
    );
}

function Group({ label, stories }: { label: string; stories: Story[] }) {
    if (!stories.length) return null;
    return (
        <div>
            <h3 className="sticky top-0 z-10 border-b border-line bg-card px-4 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-faint">
                {label}
            </h3>
            <ul className="row-list">
                {stories.map((story) => <StoryRow key={story.id} story={story} />)}
            </ul>
        </div>
    );
}

// Native replacement for TradingView's timeline widget: watchlist news (AlphAI scored, Finnhub fallback), then headlines.
export default function TopStories({ stories }: { stories: TopStoriesData }) {
    const t = useTranslations('TopStories');
    const scored = stories.watchlist.some((s) => s.relevance !== undefined);
    if (!stories.watchlist.length && !stories.market.length) {
        return (
            <div className="empty-state">
                <span className="empty-icon"><Newspaper className="size-5" /></span>
                <h3>{t('emptyTitle')}</h3>
                <p>{t('emptyBody')}</p>
            </div>
        );
    }
    return (
        <div className="flex flex-col">
            <div className="max-h-[560px] overflow-y-auto">
                <Group label={t('watchlistGroup')} stories={stories.watchlist} />
                <Group label={t('marketGroup')} stories={stories.market} />
            </div>
            <p className="border-t border-line px-4 py-3 text-[12.5px] text-faint">
                {scored ? t('creditScored') : t('creditFinnhub')}
            </p>
        </div>
    );
}

export function TopStoriesSkeleton() {
    return (
        <div className="row-list" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-start gap-3 px-4 py-3.5">
                    <span className="h-5 w-14 animate-pulse rounded-md bg-hover" />
                    <span className="flex flex-1 flex-col gap-2">
                        <span className="h-3.5 w-11/12 animate-pulse rounded-md bg-hover" />
                        <span className="h-3 w-1/3 animate-pulse rounded-md bg-hover" />
                    </span>
                </div>
            ))}
        </div>
    );
}
