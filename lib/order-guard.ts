// The order card's two guards (R39; requirements §7.1, §15 #10): when the ledger can't be trusted for this order, the
// card gives no limit or quantity to copy. Pure: the import date, today, the order's frozen total and the ledger's
// Schwab cash come in. Not a reminder and not a new feature: the card just stops short of a number that may be wrong.

/** The card hides its limit and quantity when the last Schwab CSV import is older than this. */
export const IMPORT_STALE_DAYS = 35;

/** Days between two YYYY-MM-DD dates. */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type ImportState = { state: 'never' | 'stale' | 'ok'; days: number | null };

/** 'never' (no CSV ever: the card still works from the typed amount), 'stale' (more than 35 days), 'ok'. */
export function importState(lastImportDate: string | null, today: string): ImportState {
    if (!lastImportDate) return { state: 'never', days: null };
    const days = daysBetween(lastImportDate, today);
    return { state: days > IMPORT_STALE_DAYS ? 'stale' : 'ok', days };
}

/** The order's frozen total (limit × shares) is more than the ledger's Schwab cash. Unknown cash never blocks. */
export const cashShort = (reservedCents: number, cashCents: number | null) => cashCents !== null && reservedCents > cashCents;

export type CardGate = { kind: 'import_stale'; days: number } | { kind: 'cash_short'; reservedCents: number; cashCents: number } | null;

/**
 * Whether the card may show its limit, quantity and copy buttons. The stale import comes first: with the ledger out of
 * date, its cash says nothing about this order either.
 */
export function cardGate(input: { importState: ImportState; reservedCents: number; cashCents: number | null }): CardGate {
    if (input.importState.state === 'stale') return { kind: 'import_stale', days: input.importState.days ?? 0 };
    if (cashShort(input.reservedCents, input.cashCents)) return { kind: 'cash_short', reservedCents: input.reservedCents, cashCents: input.cashCents! };
    return null;
}
