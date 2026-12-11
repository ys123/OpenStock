import React from "react";
import { cn } from "@/lib/utils";
import InfoTip from "@/components/ui/info-tip";

type PanelProps = {
    id?: string;
    title?: string;
    /** One short line (R51: Chinese at most 24 characters, English 80); the rest goes in `info`. */
    sub?: React.ReactNode;
    /** R51: the long explanation, behind an (i) next to the title. */
    info?: React.ReactNode;
    /** Anchor in the user guide (/guide#...) the tip links to. */
    guide?: string;
    action?: React.ReactNode;
    className?: string;
    bodyClassName?: string;
    children: React.ReactNode;
};

// Concentric hatch shell: a recessed hatched frame holding one raised card.
const Panel = ({ id, title, sub, info, guide, action, className, bodyClassName, children }: PanelProps) => (
    <section id={id} className={cn('hatch', className)}>
        {title && (
            <div className="section-head">
                <div className="min-w-0">
                    <h2 className="section-title flex items-center gap-1">
                        <span className="min-w-0">{title}</span>
                        {(info || guide) && <InfoTip label={title} guide={guide}>{info}</InfoTip>}
                    </h2>
                    {sub && <p className="section-sub">{sub}</p>}
                </div>
                {action}
            </div>
        )}
        <div className={cn('card', bodyClassName)}>{children}</div>
    </section>
);

export default Panel;
