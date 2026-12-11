import type { GuideHeading } from '@/lib/guide-parse';

// R53: the guide's table of contents: on the right beside the text on wide screens, above it on narrow ones.
export default function GuideToc({ headings, label }: { headings: GuideHeading[]; label: string }) {
    return (
        <nav aria-label={label} className="text-[13px]" data-guide-toc>
            <p className="kicker mb-2">{label}</p>
            <ol className="flex flex-col gap-1">
                {headings.map((h) => (
                    <li key={h.id} className={h.level === 3 ? 'ps-3' : 'font-semibold'}>
                        <a href={`#${h.id}`} className={h.level === 3 ? 'text-faint hover:text-foreground' : 'text-foreground hover:text-brand-ink'}>{h.title}</a>
                    </li>
                ))}
            </ol>
        </nav>
    );
}
