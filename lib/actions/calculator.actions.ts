'use server';

import { requireUserIdForRead } from '@/lib/better-auth/auth';
import { getReference, type Reference } from '@/lib/market/reference';

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;

// The calculator page asks for the reference close and markup of whichever ETF it is showing.
export async function fetchReference(symbol: string): Promise<Reference | null> {
    await requireUserIdForRead();
    const s = String(symbol ?? '').trim().toUpperCase();
    if (!SYMBOL.test(s)) return null;
    return getReference(s);
}
