import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireUserId = vi.fn();
vi.mock('@/lib/better-auth/auth', () => ({ requireUserId: () => requireUserId(), requireUserIdForRead: () => requireUserId() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('@/database/mongoose', () => ({ connectToDatabase: vi.fn().mockResolvedValue({}) }));
const updateOne = vi.fn();
vi.mock('@/database/models/watchlist.model', () => ({ watchlistModel: () => ({ updateOne: (...a: unknown[]) => updateOne(...a) }) }));

import { setWatchlistNote } from '@/lib/actions/watchlist.actions';
import { CANDLE_CHART_WIDGET_CONFIG } from '@/lib/constants';

describe('R21: no news, no indicators (B57, B58)', () => {
    it('nothing in app, components or lib asks for news', () => {
        const hits = execSync('grep -rn "getNews\\|NewsList" app components lib || true', { encoding: 'utf8' });
        expect(hits).toBe('');
    });

    it('the stock chart has no indicator menu, keeps none per browser and shows daily price only', () => {
        const src = readFileSync('components/stocks/StockChart.tsx', 'utf8');
        expect(src).not.toMatch(/INDICATORS|DropdownMenu|localStorage|chart-indicators/);
        const config = CANDLE_CHART_WIDGET_CONFIG('AAPL');
        expect(config.studies).toEqual([]);
        expect(config.interval).toBe('D');
        expect(config.hide_top_toolbar).toBe(true);
    });
});

describe('R21: "why I want to buy it" note (B59)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        requireUserId.mockResolvedValue('user-1');
        updateOne.mockResolvedValue({ matchedCount: 1 });
    });

    it('is stored on the server, on the user\'s own row, as one line', async () => {
        await expect(setWatchlistNote(' qqqi ', '  income\n while   I wait ')).resolves.toEqual({ ok: true, note: 'income while I wait' });
        expect(updateOne).toHaveBeenCalledWith({ userId: 'user-1', symbol: 'QQQI' }, { $set: { note: 'income while I wait' } });
    });

    it('empty clears it; too long or not a string is refused; a symbol not starred is not created', async () => {
        await setWatchlistNote('QQQI', '   ');
        expect(updateOne).toHaveBeenCalledWith({ userId: 'user-1', symbol: 'QQQI' }, { $unset: { note: 1 } });
        await expect(setWatchlistNote('QQQI', 'x'.repeat(201))).resolves.toEqual({ ok: false, error: 'invalid' });
        await expect(setWatchlistNote('QQQI', { $ne: 1 } as never)).resolves.toEqual({ ok: false, error: 'invalid' });
        updateOne.mockResolvedValue({ matchedCount: 0 });
        await expect(setWatchlistNote('NVDA', 'why')).resolves.toEqual({ ok: false, error: 'notFound' });
    });
});
