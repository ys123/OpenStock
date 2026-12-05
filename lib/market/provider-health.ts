// When each market-data source last answered, and how many Tiingo requests the server has made, for the Profile
// "Market data" row (A4: fewer than 200 Tiingo requests a day and 40 an hour). Kept in memory: it starts over when
// the container restarts, which is fine for a "is it working right now" display.

export type DataProvider = 'tiingo' | 'finnhub' | 'alphavantage';

export type ProviderHealth = {
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    lastError: string | null;
};

const health: Record<DataProvider, ProviderHealth> = {
    tiingo: { lastSuccessAt: null, lastFailureAt: null, lastError: null },
    finnhub: { lastSuccessAt: null, lastFailureAt: null, lastError: null },
    alphavantage: { lastSuccessAt: null, lastFailureAt: null, lastError: null },
};

export function markSuccess(provider: DataProvider, at = new Date()) {
    health[provider].lastSuccessAt = at.toISOString();
}

export function markFailure(provider: DataProvider, error: string, at = new Date()) {
    health[provider].lastFailureAt = at.toISOString();
    health[provider].lastError = error;
}

export function getProviderHealth(): Record<DataProvider, ProviderHealth> {
    return { tiingo: { ...health.tiingo }, finnhub: { ...health.finnhub }, alphavantage: { ...health.alphavantage } };
}

// Tests only
export function resetProviderHealth() {
    for (const p of Object.keys(health) as DataProvider[]) health[p] = { lastSuccessAt: null, lastFailureAt: null, lastError: null };
}
