'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { connectToDatabase } from '@/database/mongoose';
import {
    actionRuleModel, cashFlowModel, fillModel, ledgerImportModel, ledgerStatementModel,
} from '@/database/models/ledger.model';
import { requireUserId, requireUserIdForRead } from '@/lib/better-auth/auth';
import { parseSchwabCsv, type ActionRules } from '@/lib/ledger/schwab-csv';
import { deriveHoldings, newRows, reconcile, type Holdings, type ReconcileResult } from '@/lib/ledger/derive';
import { isCashFlowType, type CashFlowType, type FillRow, type CashFlowRow } from '@/lib/ledger/types';
import { parseCents } from '@/lib/ledger/money';

// Errors are codes; the page shows them in the viewer's language (LedgerPage.errors.*).
export type LedgerError =
    | 'tooLarge' | 'noHeader' | 'badRows' | 'invalid' | 'notFound' | 'failed';

export type LedgerEntry =
    | (Omit<FillRow, 'account'> & { id: string })
    | (Omit<CashFlowRow, 'account'> & { id: string });

export type LedgerView = {
    holdings: Holdings;
    entries: LedgerEntry[];               // newest first
    lastImport: { at: string; fileName: string; added: number; skipped: number; warnings: string[] } | null;
    statement: { asOf: string; positions: Record<string, number>; cashCents: number; createdAt: string } | null;
    reconcile: ReconcileResult | null;
    rules: { action: string; type: CashFlowType }[];
};

const MAX_FILE_BYTES = 2_000_000;
const revalidate = () => { revalidatePath('/ledger'); revalidatePath('/profile'); };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

async function loadEntries(userId: string) {
    const db = await connectToDatabase();
    const [fills, flows] = await Promise.all([
        fillModel(db).find({ userId }).lean(),
        cashFlowModel(db).find({ userId }).lean(),
    ]);
    return { db, fills, flows };
}

export async function getLedger(): Promise<LedgerView> {
    const userId = await requireUserIdForRead();
    const { db, fills, flows } = await loadEntries(userId);
    const [lastImport, statement, rules] = await Promise.all([
        ledgerImportModel(db).findOne({ userId }).sort({ createdAt: -1 }).lean(),
        ledgerStatementModel(db).findOne({ userId }).sort({ asOf: -1, createdAt: -1 }).lean(),
        actionRuleModel(db).find({ userId }).sort({ action: 1 }).lean(),
    ]);
    const entries: LedgerEntry[] = [
        ...fills.map((f) => ({
            id: String(f._id), kind: 'fill' as const, postedDate: f.postedDate, effectiveDate: f.effectiveDate, symbol: f.symbol,
            qty: f.qty, price: f.price, feesCents: f.feesCents, amountCents: f.amountCents, action: f.action,
            description: f.description, sourceRef: f.sourceRef, source: f.source,
        })),
        ...flows.map((c) => ({
            id: String(c._id), kind: 'cash_flow' as const, postedDate: c.postedDate, effectiveDate: c.effectiveDate, type: c.type,
            symbol: c.symbol, amountCents: c.amountCents, action: c.action, description: c.description,
            sourceRef: c.sourceRef, source: c.source,
        })),
    ].sort((a, b) => (a.postedDate < b.postedDate ? 1 : a.postedDate > b.postedDate ? -1 : 0));
    const holdings = deriveHoldings(entries);
    const stmt = statement && {
        asOf: statement.asOf,
        positions: Object.fromEntries(statement.positions.map((p) => [p.symbol, p.qty])),
        cashCents: statement.cashCents,
        createdAt: new Date(statement.createdAt).toISOString(),
    };
    return {
        holdings,
        entries,
        lastImport: lastImport && {
            at: new Date(lastImport.createdAt).toISOString(), fileName: lastImport.fileName,
            added: lastImport.added, skipped: lastImport.skipped, warnings: lastImport.warnings,
        },
        statement: stmt,
        reconcile: stmt ? reconcile(holdings, stmt) : null,
        rules: rules.map((r) => ({ action: r.action, type: r.type })),
    };
}

// For the Profile card: when the last import happened and whether the ledger matched the latest statement.
export async function getLedgerSummary(): Promise<{ lastImportAt: string | null; reconciled: boolean | null }> {
    try {
        const view = await getLedger();
        return { lastImportAt: view.lastImport?.at ?? null, reconciled: view.reconcile ? view.reconcile.ok : null };
    } catch {
        return { lastImportAt: null, reconciled: null };
    }
}

export type ImportResult =
    | { ok: true; added: number; skipped: number; warnings: string[] }
    | { ok: false; error: LedgerError; problems?: { line: number; problem: string }[] }
    | { ok: false; error: 'unknownActions'; unknown: { action: string; count: number; example: string }[] };

export async function importSchwabCsv(fileName: string, text: string): Promise<ImportResult> {
    const userId = await requireUserId();
    if (typeof text !== 'string' || text.length > MAX_FILE_BYTES) return { ok: false, error: 'tooLarge' };
    try {
        const db = await connectToDatabase();
        const rules: ActionRules = Object.fromEntries(
            (await actionRuleModel(db).find({ userId }).lean()).map((r) => [r.action, r.type]),
        );
        const parsed = parseSchwabCsv(text, rules);
        if (!parsed.ok) {
            if (parsed.reason === 'unknown-actions') return { ok: false, error: 'unknownActions', unknown: parsed.unknown };
            if (parsed.reason === 'bad-rows') return { ok: false, error: 'badRows', problems: parsed.problems.slice(0, 20) };
            return { ok: false, error: 'noHeader' };
        }
        const Fill = fillModel(db);
        const CashFlow = cashFlowModel(db);
        await Promise.all([Fill.init(), CashFlow.init()]); // unique indexes exist before the first write
        const refs = parsed.rows.map((r) => r.sourceRef);
        const existing = new Set([
            ...(await Fill.find({ userId, sourceRef: { $in: refs } }, { sourceRef: 1 }).lean()).map((r) => r.sourceRef),
            ...(await CashFlow.find({ userId, sourceRef: { $in: refs } }, { sourceRef: 1 }).lean()).map((r) => r.sourceRef),
        ]);
        const fresh = newRows(existing, parsed.rows);
        const record = await ledgerImportModel(db).create({
            userId, source: 'schwab_csv', fileName: String(fileName ?? '').slice(0, 200),
            fileSha256: createHash('sha256').update(text).digest('hex'),
            added: fresh.length, skipped: parsed.rows.length - fresh.length, warnings: parsed.warnings.slice(0, 50),
        });
        const importId = String(record._id);
        const strip = <T extends { kind: string }>(row: T) => { const { kind, ...rest } = row; void kind; return rest; };
        const fills = fresh.filter((r) => r.kind === 'fill').map((r) => ({ ...strip(r), userId, importId }));
        const flows = fresh.filter((r) => r.kind === 'cash_flow').map((r) => ({ ...strip(r), userId, importId }));
        // ordered:false + the unique index: a concurrent import of the same file can't double a row
        const insert = async (m: typeof Fill | typeof CashFlow, docs: object[]) => {
            if (!docs.length) return;
            try { await (m as typeof Fill).insertMany(docs, { ordered: false }); }
            catch (e) { if ((e as { code?: number })?.code !== 11000) throw e; }
        };
        await insert(Fill, fills);
        await insert(CashFlow, flows);
        revalidate();
        return { ok: true, added: fresh.length, skipped: parsed.rows.length - fresh.length, warnings: parsed.warnings };
    } catch (e) {
        console.error('Ledger import failed:', e instanceof Error ? e.message : e);
        return { ok: false, error: 'failed' };
    }
}

export async function setActionRule(action: string, type: string): Promise<{ ok: true } | { ok: false; error: LedgerError }> {
    const userId = await requireUserId();
    const clean = String(action ?? '').trim().slice(0, 80);
    if (!clean || !isCashFlowType(type) || ['Buy', 'Sell'].includes(clean)) return { ok: false, error: 'invalid' };
    const db = await connectToDatabase();
    await actionRuleModel(db).updateOne({ userId, action: clean }, { $set: { type } }, { upsert: true });
    revalidate();
    return { ok: true };
}

export async function deleteActionRule(action: string): Promise<{ ok: true }> {
    const userId = await requireUserId();
    await actionRuleModel(await connectToDatabase()).deleteOne({ userId, action: String(action ?? '') });
    revalidate();
    return { ok: true };
}

export type ManualFillInput = { date: string; symbol: string; qty: number; price: number; fees: string; note?: string };
export type ManualCashFlowInput = { date: string; type: string; amount: string; symbol?: string; note?: string };

const manualRef = () => `manual:${createHash('sha256').update(`${Date.now()}:${Math.random()}`).digest('hex').slice(0, 24)}`;

// A manual sell is a negative quantity, and must say why (requirements §5, §8.5).
export async function addManualFill(input: ManualFillInput): Promise<{ ok: true } | { ok: false; error: LedgerError }> {
    const userId = await requireUserId();
    const symbol = String(input?.symbol ?? '').trim().toUpperCase();
    const qty = Number(input?.qty);
    const price = Number(input?.price);
    const feesCents = input?.fees ? parseCents(input.fees) : 0;
    const note = String(input?.note ?? '').trim().slice(0, 500);
    if (!DATE.test(input?.date ?? '') || !SYMBOL.test(symbol) || !Number.isFinite(qty) || qty === 0
        || !Number.isFinite(price) || price <= 0 || feesCents === null || (qty < 0 && !note)) {
        return { ok: false, error: 'invalid' };
    }
    const amountCents = -Math.round(qty * price * 100) - Math.abs(feesCents);
    await fillModel(await connectToDatabase()).create({
        userId, account: 'schwab', postedDate: input.date, effectiveDate: input.date, symbol, qty, price,
        feesCents: Math.abs(feesCents), amountCents, action: qty > 0 ? 'Buy' : 'Sell', description: '',
        sourceRef: manualRef(), source: 'manual', note: note || undefined,
    });
    revalidate();
    return { ok: true };
}

export async function addManualCashFlow(input: ManualCashFlowInput): Promise<{ ok: true } | { ok: false; error: LedgerError }> {
    const userId = await requireUserId();
    const amountCents = parseCents(input?.amount);
    const symbol = String(input?.symbol ?? '').trim().toUpperCase();
    if (!DATE.test(input?.date ?? '') || !isCashFlowType(input?.type) || amountCents === null || amountCents === 0
        || (symbol && !SYMBOL.test(symbol))) {
        return { ok: false, error: 'invalid' };
    }
    await cashFlowModel(await connectToDatabase()).create({
        userId, account: 'schwab', postedDate: input.date, effectiveDate: input.date, type: input.type, symbol,
        amountCents, action: '', description: '', sourceRef: manualRef(), source: 'manual',
        note: String(input?.note ?? '').trim().slice(0, 500) || undefined,
    });
    revalidate();
    return { ok: true };
}

// Only manual rows can be deleted: imported ones come back from the broker's file anyway.
export async function deleteManualEntry(kind: 'fill' | 'cash_flow', id: string): Promise<{ ok: true } | { ok: false; error: LedgerError }> {
    const userId = await requireUserId();
    if (!/^[a-f\d]{24}$/i.test(String(id))) return { ok: false, error: 'notFound' };
    const db = await connectToDatabase();
    const m = kind === 'fill' ? fillModel(db) : cashFlowModel(db);
    const res = await (m as ReturnType<typeof fillModel>).deleteOne({ _id: id, userId, source: 'manual' });
    if (!res.deletedCount) return { ok: false, error: 'notFound' };
    revalidate();
    return { ok: true };
}

export type StatementInput = { asOf: string; cash: string; positions: { symbol: string; qty: string }[] };

// What Schwab shows (Positions page or a monthly statement): the ledger is checked against the latest one.
export async function saveStatement(input: StatementInput): Promise<{ ok: true } | { ok: false; error: LedgerError }> {
    const userId = await requireUserId();
    const cashCents = parseCents(input?.cash);
    const positions = (Array.isArray(input?.positions) ? input.positions : [])
        .map((p) => ({ symbol: String(p?.symbol ?? '').trim().toUpperCase(), qty: Number(String(p?.qty ?? '').trim()) }))
        .filter((p) => p.symbol || String(p.qty) !== '0');
    if (!DATE.test(input?.asOf ?? '') || cashCents === null || positions.length > 50
        || positions.some((p) => !SYMBOL.test(p.symbol) || !Number.isFinite(p.qty) || p.qty < 0)) {
        return { ok: false, error: 'invalid' };
    }
    await ledgerStatementModel(await connectToDatabase()).create({
        userId, account: 'schwab', asOf: input.asOf, cashCents, positions: positions.filter((p) => p.qty > 0),
    });
    revalidate();
    return { ok: true };
}
