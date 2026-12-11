import React from 'react';
import type { LucideIcon } from 'lucide-react';

// R53: from upstream components/marketing/IconCard.tsx (origin/main): icon well, title, short body, footer.
export default function IconCard({ icon: Icon, title, href, children, footer }: { icon: LucideIcon; title: string; href?: string; children: React.ReactNode; footer?: React.ReactNode }) {
    const body = (
        <div className="card flex h-full flex-col gap-3 p-5">
            <span className="bento-ico size-9 bg-brand-soft text-brand-ink"><Icon className="size-[18px]" /></span>
            <h3 className="text-[16px] font-bold tracking-[-0.02em]">{title}</h3>
            <div className="text-[14px] leading-relaxed text-muted-foreground">{children}</div>
            {footer && <div className="mt-auto pt-1">{footer}</div>}
        </div>
    );
    return <div className="hatch" data-icon-card>{href ? <a href={href} className="flex h-full flex-col hover:[&_h3]:text-brand-ink">{body}</a> : body}</div>;
}
