// R29: which of the two stock-page views a symbol opens on. "In the plan" = named by the investment policy in force
// (an ETF of the basket or a stock with a plan) or held in the ledger now. In the plan: the decision view (R28) by
// default, the watch view on request. Out of the plan: the watch view only. A symbol added to the policy stays out
// of the plan while the change cools off, and comes in on the day it takes effect.

import { policyAt, settingsInForce, basketOf, type PolicyVersion } from '@/lib/policy';

export type ChartView = 'plan' | 'watch';
export const CHART_VIEWS: readonly ChartView[] = ['plan', 'watch'];

export const isChartView = (v: unknown): v is ChartView => v === 'plan' || v === 'watch';

/** In the plan at `now`: in the basket or the stock plans of the version in force, or held (any account). */
export function isInPlan(input: { versions: PolicyVersion[]; now: Date; symbol: string; heldQty: number }): boolean {
    if (input.heldQty > 1e-9) return true;
    const s = settingsInForce(policyAt(input.versions, input.now).current);
    return basketOf(s).includes(input.symbol) || s.stockPlans.some((p) => p.symbol === input.symbol);
}

/** The view to show: out of the plan always "watch"; in the plan "watch" only when asked for. */
export function resolveView(inPlan: boolean, requested: unknown): ChartView {
    if (!inPlan) return 'watch';
    return requested === 'watch' ? 'watch' : 'plan';
}
