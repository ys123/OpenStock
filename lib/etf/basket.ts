// The ETFs bought at Schwab on the weekly plan (requirements §2, §6). Stocks and IBKR are paused, so nothing here
// mentions them. Target weights and the rest of the settings arrive with /plan (stage 2).
export const ETF_BASKET = ['QQQI', 'JEPQ', 'JEPI', 'DIVO', 'SCHD'] as const;
export type EtfSymbol = (typeof ETF_BASKET)[number];
