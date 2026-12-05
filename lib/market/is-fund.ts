import 'server-only';
import { getPolicyState } from '@/lib/actions/policy.actions';
import { isUsEtp } from '@/lib/actions/finnhub.actions';
import { DEFAULT_POLICY, basketOf } from '@/lib/policy';

/** Whether a symbol is a fund: one of the ETFs this user's policy versions name (R7), else Finnhub types it as an
 *  exchange-traded product. The policy check avoids a lookup for the ETFs the plan buys. */
export async function isFund(symbol: string): Promise<boolean> {
    const { versions } = await getPolicyState();
    const basket = new Set([...basketOf(DEFAULT_POLICY), ...versions.flatMap((v) => basketOf(v.settings))]);
    return basket.has(symbol.toUpperCase()) || isUsEtp(symbol);
}

/** The ETF basket of the policy version in force, for server pages. */
export async function basketInForce(): Promise<string[]> {
    const { current } = await getPolicyState();
    return basketOf(current?.settings ?? DEFAULT_POLICY);
}
