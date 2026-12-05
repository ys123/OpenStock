import 'server-only';
import { getEtfProfile } from '@/lib/actions/fundamentals.actions';
import { getLedger, type LedgerView } from '@/lib/actions/ledger.actions';
import { exposureOf, weightsFromHoldings, type Account, type EtfWeights, type Exposure } from '@/lib/exposure';
import { getLedgerPrices } from '@/lib/ledger/prices';
import { valueLedger } from '@/lib/ledger/value';
import { getPolicyState } from '@/lib/actions/policy.actions';
import { basketOf, settingsInForce } from '@/lib/policy';

export type ExposureView = Exposure & { ibkrConnected: boolean; missingWeights: string[] };

// Look-through exposure for a stock symbol on the order card. Both accounts come from their own ledgers at the last
// close (R10): IBKR from the Flex pulls, Schwab from its CSV imports; the single-stock limit is judged on IBKR alone.
// ETF weights come from Alpha Vantage ETF_PROFILE (cached seven days) and are asked only for the ETFs actually held,
// so typing symbols on the card never spends more of the 25-a-day quota.
export async function getExposure(symbol: string): Promise<ExposureView | null> {
    // The policy version in force: a change still cooling off does not apply yet
    const policy = settingsInForce((await getPolicyState()).current);
    if (basketOf(policy).includes(symbol)) return null;
    const [schwabView, ibkrView] = await Promise.all([getLedger('schwab'), getLedger('ibkr')]);
    if (Object.keys(schwabView.holdings.positions).includes(symbol)) return null; // Schwab holds ETFs only: a fund, not a stock
    const symbols = [...new Set([...Object.keys(schwabView.holdings.positions), ...Object.keys(ibkrView.holdings.positions)])];
    const prices = symbols.length ? await getLedgerPrices(symbols) : { prices: {} };
    const snapshot = (view: LedgerView): Account => {
        const value = valueLedger(view.entries, prices.prices);
        const positions: Record<string, number> = {};
        for (const p of value.positions) if (p.qty > 0 && p.marketValueCents !== null) positions[p.symbol] = p.marketValueCents;
        return { positions, cashCents: value.cashCents };
    };
    const schwab = snapshot(schwabView);
    const ibkr = snapshot(ibkrView);

    const weights: EtfWeights = {};
    const missingWeights: string[] = [];
    const funds = Object.keys(schwab.positions); // the ETFs: everything Schwab holds
    await Promise.all(funds.map(async (etf) => {
        const profile = await getEtfProfile(etf).catch(() => null);
        if (profile?.holdings.length) weights[etf] = weightsFromHoldings(profile.holdings);
        else missingWeights.push(etf);
    }));
    const e = exposureOf(symbol, ibkr, schwab, weights, policy.singleStockLimit);
    return { ...e, ibkrConnected: ibkrView.entries.length > 0 || ibkrView.statement !== null, missingWeights: missingWeights.sort() };
}
