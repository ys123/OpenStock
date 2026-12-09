import { cn } from '@/lib/utils';

export type NoteLine = { key: string; text: string; tone?: 'down' };

// R22: the one "notes" card under the order: ladder notes, live price, base rates, most underweight, single-stock
// share, one line each in a fixed order (the caller's). Nothing to say: no card.
export default function OrderNotes({ lines, label }: { lines: NoteLine[]; label: string }) {
    if (!lines.length) return null;
    return (
        <section className="card flex flex-col gap-1 p-3.5 text-[12.5px] text-faint num" aria-label={label}>
            <h2 className="text-[12px] font-semibold text-muted-foreground">{label}</h2>
            {lines.map((l) => (
                <p key={l.key} data-note={l.key} className={cn(l.tone === 'down' && 'text-down')}>{l.text}</p>
            ))}
        </section>
    );
}
