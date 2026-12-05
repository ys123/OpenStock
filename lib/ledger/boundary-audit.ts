// Boundary-week review (R17): for each boundary week, what the user chose and the worst dip after buying, for
// "merged" (everything at d1's close) and "split" (the last buy at its close and d1 at its close, weighted by their
// planned amounts), over the next 5 and 21 sessions, with the same measure as the entry audit (entry-audit.ts):
//     mae_h = lowest low of the h sessions after the buy / buy price - 1
// Measured afterwards, from stored closes; nothing here feeds back into the choice. Under 12 weeks: data only.

import { HORIZONS, maeAt, stat, type AuditBar, type Stat } from '@/lib/ledger/entry-audit';
import type { BoundaryChoice } from '@/lib/boundary';

export const MIN_BOUNDARY_WEEKS = 12;

export type BoundaryWeekRow = { last: string; d1: string; symbol: string; choice: BoundaryChoice; lastAmount: number; d1Amount: number };
type Mae = { 5: number; 21: number };
export type BoundaryAudited = BoundaryWeekRow & { merged: Mae | null; split: Mae | null };
export type BoundaryAudit = { weeks: BoundaryAudited[]; n: number; diff21: Stat | null };

export function auditBoundaryWeeks(rows: BoundaryWeekRow[], barsBySymbol: Record<string, AuditBar[]>): BoundaryAudit {
    const weeks = rows.map((r): BoundaryAudited => {
        const bars = barsBySymbol[r.symbol] ?? [];
        const iL = bars.findIndex((b) => b.date === r.last);
        const iD = bars.findIndex((b) => b.date === r.d1);
        if (iL < 0 || iD < 0) return { ...r, merged: null, split: null };
        const total = r.lastAmount + r.d1Amount;
        const wL = total > 0 ? r.lastAmount / total : 0.5;
        const at = (h: number) => {
            const m = maeAt(bars, iD, h, bars[iD].close);
            const l = maeAt(bars, iL, h, bars[iL].close);
            return m === null || l === null ? null : { merged: m, split: wL * l + (1 - wL) * m };
        };
        const [a5, a21] = HORIZONS.map(at);
        if (!a5 || !a21) return { ...r, merged: null, split: null };
        return { ...r, merged: { 5: a5.merged, 21: a21.merged }, split: { 5: a5.split, 21: a21.split } };
    });
    const done = weeks.filter((w) => w.merged && w.split);
    // merged - split: negative = merging had the deeper dip that week
    const diff21 = done.length >= MIN_BOUNDARY_WEEKS ? stat(done.map((w) => w.merged![21] - w.split![21])) : null;
    return { weeks, n: done.length, diff21 };
}
