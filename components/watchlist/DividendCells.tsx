import { formatDividendDate, type DividendSnapshot } from '@/lib/dividends';

// The yield and next ex-date cells of a watchlist row. The yield uses the row's current price, so it follows the
// live quote; a symbol that paid nothing in the last year shows a dash rather than 0%.
export function DividendYieldCell({ snapshot, price, className }: { snapshot?: DividendSnapshot; price: number; className?: string }) {
    const value = snapshot && snapshot.ttmAmount > 0 && price > 0 ? (snapshot.ttmAmount / price) * 100 : null;
    return <td className={`is-num text-muted-foreground ${className ?? ''}`}>{value === null ? '—' : `${value.toFixed(2)}%`}</td>;
}

export function NextExDateCell({ snapshot, locale, estimatedHint, className }: { snapshot?: DividendSnapshot; locale: string; estimatedHint: string; className?: string }) {
    const next = snapshot?.nextExDate;
    return (
        <td className={`is-num whitespace-nowrap text-muted-foreground ${className ?? ''}`} title={next && snapshot?.nextEstimated ? estimatedHint : undefined}>
            {next ? `${snapshot?.nextEstimated ? '≈ ' : ''}${formatDividendDate(next, locale)}` : '—'}
        </td>
    );
}
