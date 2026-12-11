import 'server-only';
import { connectToDatabase } from '@/database/mongoose';
import { auditEventModel, type AuditOp, type AuditTarget } from '@/database/models/audit-event.model';

export type AuditRow = { target: AuditTarget; op: AuditOp; result: string; last4?: string; at: string };

const LAST4 = /^[\x21-\x7E]{4}$/;
const RESULT = /^[a-z0-9-]{1,40}$/;

/**
 * One operation record (R35). Takes only the last four characters, never the secret, and drops anything that doesn't
 * look like a short code so a caller can't pass a key in by mistake. Never throws: a failed write must not turn a
 * saved key into an error for the user.
 */
export async function recordAudit(userId: string, target: AuditTarget, op: AuditOp, result: string, last4?: string): Promise<void> {
    try {
        const db = await connectToDatabase();
        await auditEventModel(db).create({
            userId, target, op,
            result: RESULT.test(result) ? result : 'other',
            ...(last4 && LAST4.test(last4) ? { last4 } : {}),
            at: new Date(),
        });
    } catch {
        console.error(`[audit] write failed target=${target} op=${op} user=${userId}`);
    }
}

export async function recentAudit(userId: string, limit = 5): Promise<AuditRow[]> {
    try {
        const db = await connectToDatabase();
        const rows = await auditEventModel(db).find({ userId }).sort({ at: -1 }).limit(limit).lean();
        return rows.map((r) => ({ target: r.target, op: r.op, result: r.result, ...(r.last4 ? { last4: r.last4 } : {}), at: new Date(r.at).toISOString() }));
    } catch {
        return [];
    }
}
