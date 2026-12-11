import React from 'react';

// R53: from upstream components/marketing/PageHero.tsx (origin/main), without the marketing copy: kicker, one
// headline, one supporting line, tags.
export default function PageHero({ kicker, title, sub, children }: { kicker: string; title: React.ReactNode; sub?: string; children?: React.ReactNode }) {
    return (
        <section className="pt-10 md:pt-14" data-guide-hero>
            <p className="kicker text-brand-ink">{kicker}</p>
            <h1 className="mt-3 max-w-3xl text-[30px] font-bold leading-[1.1] tracking-[-0.04em] md:text-[44px]">{title}</h1>
            {sub && <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-muted-foreground">{sub}</p>}
            {children && <div className="mt-6 flex flex-wrap gap-2">{children}</div>}
        </section>
    );
}
