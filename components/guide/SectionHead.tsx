// R53: from upstream components/marketing/SectionHead.tsx (origin/main). Each `##` of the guide renders as one.
export default function SectionHead({ id, kicker, title, sub }: { id?: string; kicker?: string | null; title: string; sub?: string }) {
    return (
        <div className="mb-6 mt-16 max-w-2xl scroll-mt-6 first:mt-0" id={id} data-section-head>
            {kicker && <p className="kicker text-brand-ink">{kicker}</p>}
            <h2 className="mt-2 text-[26px] font-bold leading-[1.15] tracking-[-0.03em] md:text-[32px]">
                {id ? <a href={`#${id}`} className="hover:text-brand-ink">{title}</a> : title}
            </h2>
            {sub && <p className="mt-3 text-[15px] text-muted-foreground">{sub}</p>}
        </div>
    );
}
