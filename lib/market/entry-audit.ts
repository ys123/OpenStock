import 'server-only';
import { auditEntries, type AuditBar, type AuditFill, type EntryAudit } from '@/lib/ledger/entry-audit';
import { getDailyBarsResult } from '@/lib/market/daily-bars';
import { addDays } from '@/lib/nyse-calendar';

// The entry audit for the ledger's buy fills, with the stored Tiingo bars from a week before the first buy.
export async function getEntryAudit(fills: AuditFill[]): Promise<EntryAudit> {
    const buys = fills.filter((f) => f.qty > 0);
    const first: Record<string, string> = {};
    for (const f of buys) if (!first[f.symbol] || f.date < first[f.symbol]) first[f.symbol] = f.date;
    const bars: Record<string, AuditBar[]> = {};
    await Promise.all(Object.entries(first).map(async ([symbol, date]) => {
        const r = await getDailyBarsResult(symbol, addDays(date, -7)).catch(() => null);
        if (r) bars[symbol] = r.bars;
    }));
    return auditEntries(buys, bars);
}
