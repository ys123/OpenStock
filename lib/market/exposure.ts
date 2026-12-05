import 'server-only';
import { getEtfProfile } from '@/lib/actions/fundamentals.actions';
import { getLedger } from '@/lib/actions/ledger.actions';
import { ETF_BASKET } from '@/lib/etf/basket';
import { exposureOf, weightsFromHoldings, type EtfWeights, type Exposure } from '@/lib/exposure';
import { getLedgerPrices } from '@/lib/ledger/prices';
import { valueLedger } from '@/lib/ledger/value';
import { getPolicyState } from '@/lib/actions/policy.actions';
import { settingsInForce } from '@/lib/policy';

export type ExposureView = Exposure & { ibkrConnected: boolean; missingWeights: string[] };

// Look-through exposure for a stock symbol on the order card. Schwab positions come from the ledger at the last
// close; IBKR is not connected yet (T12), so its account is empty and the single-stock limit has nothing to judge. ETF weights
// come from Alpha Vantage ETF_PROFILE (cached seven days) and are asked only for the ETFs actually held, so typing
// symbols on the card never spends more of the 25-a-day quota.
export async function getExposure(symbol: string): Promise<ExposureView | null> {
    if ((ETF_BASKET as readonly string[]).includes(symbol)) return null;
    const view = await getLedger();
    const symbols = Object.keys(view.holdings.positions);
    if (symbols.includes(symbol)) return null; // Schwab holds ETFs only: a held symbol is a fund, not a stock
    const prices = await getLedgerPrices(symbols);
    const value = valueLedger(view.entries, prices.prices);
    const positions: Record<string, number> = {};
    for (const p of value.positions) if (p.qty > 0 && p.marketValueCents !== null) positions[p.symbol] = p.marketValueCents;
    const schwab = { positions, cashCents: value.cashCents };

    const weights: EtfWeights = {};
    const missingWeights: string[] = [];
    await Promise.all(Object.keys(positions).map(async (etf) => {
        const profile = await getEtfProfile(etf).catch(() => null);
        if (profile?.holdings.length) weights[etf] = weightsFromHoldings(profile.holdings);
        else missingWeights.push(etf);
    }));
    // The limit of the policy version in force: a change still cooling off does not apply yet
    const limit = settingsInForce((await getPolicyState()).current).singleStockLimit;
    const e = exposureOf(symbol, { positions: {}, cashCents: 0 }, schwab, weights, limit);
    return { ...e, ibkrConnected: false, missingWeights: missingWeights.sort() };
}
