import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { actionRuleModel } from '@/database/models/ledger.model';
import { ibkrConnectionModel } from '@/database/models/ibkr-connection.model';
import { providerEventModel } from '@/database/models/provider-event.model';
import { decryptSecret, secretAad } from '@/lib/secrets/crypto';
import { fetchFlexStatement, maskToken, type FlexError } from '@/lib/ibkr/flex';
import { parseFlexXml, type IbkrRules } from '@/lib/ibkr/parse';
import { tokenState } from '@/lib/ibkr/token';
import { writeImport, writeStatement } from '@/lib/ledger/store';
import { nowInNewYork } from '@/lib/nyse-calendar';
import type { CashFlowType } from '@/lib/ledger/types';

export const IBKR_SECRET_PURPOSE = 'ibkr_flex';

export type IbkrSyncError = FlexError | 'notConnected' | 'unreadable' | 'notFlex' | 'unknownTypes' | 'failed';
export type IbkrSyncResult =
    | { ok: true; added: number; skipped: number; warnings: string[] }
    | { ok: false; error: IbkrSyncError; unknown?: { action: string; count: number; example: string }[] };

/** The decrypted token and Query ID, server side only. Never returned by an action. */
export async function readIbkrCredentials(userId: string): Promise<{ state: 'none' } | { state: 'unreadable' } | { state: 'ok'; token: string; queryId: string; expiresOn: string }> {
    const db = await connectToDatabase();
    const row = await ibkrConnectionModel(db).findOne({ userId }).lean();
    if (!row) return { state: 'none' };
    try {
        const token = decryptSecret({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.authTag }, secretAad(userId, IBKR_SECRET_PURPOSE));
        return { state: 'ok', token, queryId: row.queryId, expiresOn: row.expiresOn };
    } catch {
        return { state: 'unreadable' };
    }
}

async function record(userId: string, ok: boolean, patch: { error?: string; added?: number; paused?: { action: string; count: number; example: string }[] }) {
    const db = await connectToDatabase();
    const at = new Date();
    await Promise.all([
        providerEventModel(db).create({ provider: 'ibkr', userId, ok, request: false, at, ...(patch.error ? { error: patch.error } : {}), ...(typeof patch.added === 'number' ? { added: patch.added } : {}) }),
        ibkrConnectionModel(db).updateOne({ userId }, {
            $set: { lastSyncAt: at, lastSyncOk: ok, lastError: patch.error ?? '', lastAdded: patch.added ?? 0, ...(patch.paused ? { paused: patch.paused } : {}) },
        }),
    ]).catch((e) => console.warn('[ibkr] could not record the sync:', e instanceof Error ? e.message : e));
}

/**
 * Books one Flex report into the IBKR ledger: pulled with the saved token, or `upload` (history XML exported from
 * Client Portal, R10 §5) through the same parser and de-duplication. Every outcome is written to provider_events.
 */
export async function runIbkrSync(userId: string, upload?: { fileName: string; xml: string }): Promise<IbkrSyncResult> {
    let xml = upload?.xml;
    let token: string | undefined;
    if (!upload) {
        const creds = await readIbkrCredentials(userId);
        if (creds.state === 'none') return { ok: false, error: 'notConnected' };
        if (creds.state === 'unreadable') { await record(userId, false, { error: 'unreadable' }); return { ok: false, error: 'unreadable' }; }
        if (tokenState(creds.expiresOn, nowInNewYork().date).state === 'expired') {
            await record(userId, false, { error: 'expired' });
            return { ok: false, error: 'expired' };
        }
        token = creds.token;
        const flex = await fetchFlexStatement(creds.token, creds.queryId);
        if (!flex.ok) {
            await record(userId, false, { error: flex.code ? `${flex.error} (${flex.code})` : flex.error });
            return { ok: false, error: flex.error };
        }
        xml = flex.xml;
    }
    try {
        const db = await connectToDatabase();
        const rules: IbkrRules = Object.fromEntries(
            (await actionRuleModel(db).find({ userId, action: /^ibkr:/ }).lean()).map((r) => [r.action, r.type as CashFlowType]),
        );
        const parsed = parseFlexXml(xml ?? '', rules);
        if (!parsed.ok) {
            if (parsed.reason === 'unknown-types') {
                await record(userId, false, { error: 'unknownTypes', paused: parsed.unknown });
                return { ok: false, error: 'unknownTypes', unknown: parsed.unknown };
            }
            await record(userId, false, { error: 'notFlex' });
            return { ok: false, error: 'notFlex' };
        }
        const { added, skipped } = await writeImport(userId, {
            account: 'ibkr', source: 'ibkr_flex', fileName: upload?.fileName ?? 'Flex Web Service', text: xml ?? '',
            rows: parsed.rows, warnings: parsed.warnings,
        });
        if (parsed.statement && parsed.statement.cashCents !== null) {
            await writeStatement(userId, 'ibkr', 'ibkr_flex', { ...parsed.statement, cashCents: parsed.statement.cashCents });
        }
        await record(userId, true, { added, paused: [] });
        return { ok: true, added, skipped, warnings: parsed.warnings };
    } catch (e) {
        console.error('[ibkr] sync failed:', maskToken(e instanceof Error ? e.message : String(e), token));
        await record(userId, false, { error: 'failed' });
        return { ok: false, error: 'failed' };
    }
}

type SyncAllResult = { users: number; synced: number; added: number; errors: string[] };
let running: Promise<SyncAllResult> | null = null;

/**
 * The daily pull for every user with a saved connection, one after the other (IBKR limits requests per token). A call
 * that arrives while a pull is running (a cron retry, two crontab lines) waits for that one instead of starting a
 * second: two at once would spend IBKR's ten requests a minute twice and race on the same rows.
 */
export function syncAllIbkr(): Promise<SyncAllResult> {
    running ??= syncAllOnce().finally(() => { running = null; });
    return running;
}

async function syncAllOnce(): Promise<SyncAllResult> {
    const db = await connectToDatabase();
    const users = await ibkrConnectionModel(db).distinct('userId') as string[];
    const out = { users: users.length, synced: 0, added: 0, errors: [] as string[] };
    for (const userId of users) {
        const r = await runIbkrSync(userId);
        if (r.ok) { out.synced++; out.added += r.added; } else out.errors.push(r.error);
    }
    return out;
}
