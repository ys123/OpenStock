export const CASH_FLOW_TYPES = ['deposit', 'distribution', 'other'] as const;
export type CashFlowType = (typeof CASH_FLOW_TYPES)[number];
export const isCashFlowType = (v: unknown): v is CashFlowType => CASH_FLOW_TYPES.includes(v as CashFlowType);

export type EntrySource = 'schwab_csv' | 'manual';

// Dates are exchange-local YYYY-MM-DD. postedDate is when the broker booked it, effectiveDate the "as of" date
// (the same unless the CSV says "as of"); XIRR later uses effectiveDate.
export type FillRow = {
    kind: 'fill';
    account: 'schwab';
    postedDate: string;
    effectiveDate: string;
    symbol: string;
    qty: number;          // negative for a sell
    price: number;
    feesCents: number;
    amountCents: number;  // the cash effect, as the broker states it (negative for a buy)
    action: string;
    description: string;
    sourceRef: string;
    source: EntrySource;
};

export type CashFlowRow = {
    kind: 'cash_flow';
    account: 'schwab';
    postedDate: string;
    effectiveDate: string;
    type: CashFlowType;
    symbol: string;       // the ETF a distribution came from; '' otherwise
    amountCents: number;
    action: string;
    description: string;
    sourceRef: string;
    source: EntrySource;
};

export type LedgerRow = FillRow | CashFlowRow;
