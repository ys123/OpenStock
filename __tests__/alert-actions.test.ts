import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { alertFires, isRetiredAlert } from '@/lib/alerts';

// Server actions are public endpoints: these tests pin that alerts are always scoped to the
// signed-in user, never to an id sent by the client. Adapted from #93.

const requireUserId = vi.fn();
vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: () => requireUserId(), requireUserIdForRead: () => requireUserId() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/database/mongoose', () => ({ connectToDatabase: vi.fn().mockResolvedValue({}) }));
// Alerts are switched off in this version; most tests run with them on to cover the create path
const flags = { alertsEnabled: true };
vi.mock('@/lib/market-data', () => ({ get alertsEnabled() { return flags.alertsEnabled; } }));

const findOneAndDelete = vi.fn();
const create = vi.fn();
const countDocuments = vi.fn().mockResolvedValue(0);
vi.mock('@/database/models/alert.model', () => ({
    alertModel: () => ({
        findOneAndDelete: (...args: unknown[]) => findOneAndDelete(...args),
        create: (...args: unknown[]) => create(...args),
        countDocuments: (...args: unknown[]) => countDocuments(...args),
    }),
}));

import { createAlert, deleteAlert } from '@/lib/actions/alert.actions';

describe('alert actions are scoped to the session user', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        requireUserId.mockResolvedValue('user-123');
        findOneAndDelete.mockResolvedValue({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', userId: 'user-123' });
        create.mockImplementation(async (doc: unknown) => doc);
    });

    it('caps active alerts per user, counting only that user’s', async () => {
        countDocuments.mockResolvedValueOnce(50);
        await expect(createAlert({ symbol: 'AAPL', targetPrice: 200, condition: 'ABOVE' })).rejects.toThrow('up to 50 active alerts');
        expect(countDocuments).toHaveBeenCalledWith({ userId: 'user-123', active: true });
        expect(create).not.toHaveBeenCalled();
    });

    it('deletes the user’s own alert', async () => {
        await expect(deleteAlert('aaaaaaaaaaaaaaaaaaaaaaaa')).resolves.toEqual({ success: true });
        expect(findOneAndDelete).toHaveBeenCalledWith({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', userId: 'user-123' });
    });

    it('rejects signed-out calls before touching the database', async () => {
        requireUserId.mockRejectedValue(new Error('Unauthorized'));
        await expect(deleteAlert('aaaaaaaaaaaaaaaaaaaaaaaa')).rejects.toThrow('Unauthorized');
        expect(findOneAndDelete).not.toHaveBeenCalled();
    });

    it('cannot delete another user’s alert: the query always carries the session user', async () => {
        findOneAndDelete.mockResolvedValue(null); // someone else's alert matches nothing
        await deleteAlert('bbbbbbbbbbbbbbbbbbbbbbbb');
        expect(findOneAndDelete).toHaveBeenCalledWith({ _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', userId: 'user-123' });
    });

    it('creates alerts for the session user, ignoring any userId sent by the client', async () => {
        await createAlert({ symbol: 'AAPL', targetPrice: 200, condition: 'ABOVE', userId: 'attacker' } as never);
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-123', symbol: 'AAPL' }));
    });

    it('refuses new alerts while price alert checks are turned off', async () => {
        flags.alertsEnabled = false;
        try {
            await expect(createAlert({ symbol: 'AAPL', targetPrice: 200, condition: 'ABOVE' })).rejects.toThrow('Price alert checks are turned off');
            expect(create).not.toHaveBeenCalled();
        } finally {
            flags.alertsEnabled = true;
        }
    });

    it('refuses alerts the checker could never price', async () => {
        await expect(createAlert({ symbol: 'RELIANCE.NS', targetPrice: 1000, condition: 'ABOVE' })).rejects.toThrow('US stocks and crypto');
        expect(create).not.toHaveBeenCalled();
    });
});

describe('createAlert validates untrusted input', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        requireUserId.mockResolvedValue('user-123');
        create.mockImplementation(async (doc: unknown) => doc);
    });

    it('rejects symbols that could carry markup into alert emails', async () => {
        await expect(createAlert({ symbol: '<img src=x>', targetPrice: 1, condition: 'ABOVE' })).rejects.toThrow('Invalid symbol');
        expect(create).not.toHaveBeenCalled();
    });

    it('rejects unknown conditions', async () => {
        await expect(createAlert({ symbol: 'AAPL', targetPrice: 1, condition: 'SIDEWAYS' as never })).rejects.toThrow('Invalid condition');
    });

    it('stores only validated fields, so callers cannot pre-trigger or extend an alert', async () => {
        await createAlert({ symbol: ' brk.b ', targetPrice: 400, condition: 'BELOW', triggered: true, expiresAt: new Date(2100, 0) } as never);
        expect(create).toHaveBeenCalledWith({ userId: 'user-123', symbol: 'BRK.B', targetPrice: 400, condition: 'BELOW', active: true });
    });
});

describe('moving-average alerts are retired (R21, B58)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        requireUserId.mockResolvedValue('user-123');
        create.mockImplementation(async (doc: unknown) => doc);
    });

    it('refuses a new moving-average alert', async () => {
        await expect(createAlert({ symbol: 'AAPL', condition: 'ABOVE', target: 'SMA', smaPeriod: 50 } as never)).rejects.toThrow('Only price alerts');
        expect(create).not.toHaveBeenCalled();
    });

    it('an old moving-average alert never fires; a price alert fires at its price', () => {
        const old = { target: 'SMA' as const, condition: 'ABOVE' as const, targetPrice: 105, active: true };
        expect(isRetiredAlert(old)).toBe(true);
        for (const price of [1, 105, 110, 10_000]) expect(alertFires(old, price)).toBe(false);
        expect(alertFires({ condition: 'ABOVE', targetPrice: 100 }, 100)).toBe(true);
        expect(alertFires({ target: 'PRICE', condition: 'BELOW', targetPrice: 100 }, 101)).toBe(false);
        expect(alertFires({ condition: 'BELOW', targetPrice: 100, triggered: true }, 90)).toBe(false);
    });

    it('the modal offers a price only, and the list marks old ones retired', () => {
        const modal = readFileSync('components/watchlist/CreateAlertModal.tsx', 'utf8');
        expect(modal).not.toMatch(/SMA|smaPeriod|typeSma/);
        expect(readFileSync('components/watchlist/AlertsPanel.tsx', 'utf8')).toMatch(/isRetiredAlert\(alert\)/);
        expect(JSON.parse(readFileSync('messages/zh.json', 'utf8')).AlertsPanel.status.retired).toBe('已停用');
    });
});
