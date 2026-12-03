// Pure parsing for the Twelve Data and Alpha Vantage answers behind the dividend yield and financials cards.
// No fetching and no keys here, so tests can feed recorded answers straight in.

export const TWELVE_DATA_URL = 'https://api.twelvedata.com';
export const ALPHA_VANTAGE_URL = 'https://www.alphavantage.co/query';

export type FundamentalsSource = 'finnhub' | 'twelvedata' | 'alphavantage';

export const SOURCE_NAMES: Record<FundamentalsSource, string> = {
    finnhub: 'Finnhub',
    twelvedata: 'Twelve Data',
    alphavantage: 'Alpha Vantage',
};

// invalid: the key was refused. plan: the key works but this endpoint needs a paid plan. quota: daily allowance used
// up. burst: too many requests in the last second or minute. no-data: nothing for this symbol.
export type ProviderError = 'invalid' | 'plan' | 'quota' | 'burst' | 'no-data' | 'other';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// Twelve Data errors: { code: 401 | 403 | 404 | 429 | ..., message, status: 'error' }, often with HTTP 200
export function twelveDataError(body: unknown): ProviderError | null {
    if (!isObject(body)) return 'other';
    if (body.status !== 'error' && !(typeof body.code === 'number' && body.code >= 400)) return null;
    const message = typeof body.message === 'string' ? body.message : '';
    switch (body.code) {
        case 401: return 'invalid';
        case 403: return 'plan';
        case 429: return /minute/i.test(message) ? 'burst' : 'quota';
        case 400:
        case 404: return 'no-data';
        default: return /plan|upgrad/i.test(message) ? 'plan' : 'other';
    }
}

// Alpha Vantage answers HTTP 200 with { "Error Message" }, { "Information" } or { "Note" } instead of data
export function alphaVantageError(body: unknown): ProviderError | null {
    if (!isObject(body)) return 'other';
    const error = body['Error Message'];
    if (typeof error === 'string') return /apikey/i.test(error) ? 'invalid' : 'no-data';
    const note = [body.Information, body.Note].find((value): value is string => typeof value === 'string');
    if (note === undefined) return null;
    if (/premium endpoint/i.test(note)) return 'plan';
    if (/per second/i.test(note)) return 'burst';
    if (/apikey/i.test(note) && /invalid/i.test(note)) return 'invalid';
    return 'quota';
}

const toNumber = (value: unknown): number | null => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string' || value.trim() === '' || value === 'None') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

// Twelve Data /statistics: yields are fractions (0.0031 = 0.31%). Forward first, like Finnhub's indicated annual.
export function twelveDataDividendYield(body: unknown): number | null {
    if (!isObject(body) || !isObject(body.statistics)) return null;
    const dividends = body.statistics.dividends_and_splits;
    if (!isObject(dividends)) return null;
    const fraction = toNumber(dividends.forward_annual_dividend_yield) ?? toNumber(dividends.trailing_annual_dividend_yield);
    return fraction === null || fraction < 0 ? null : fraction * 100;
}

const DAY_MS = 86_400_000;

// Alpha Vantage DIVIDENDS: the cash paid with an ex-date in the last 365 days, over today's price, in percent.
// A symbol with a history but nothing in the last year yields 0; one with no history at all is unknown (null).
export function alphaVantageTtmYield(body: unknown, price: number | null | undefined, now = new Date()): number | null {
    if (!isObject(body) || !Array.isArray(body.data)) return null;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
    if (body.data.length === 0) return null;
    const since = now.getTime() - 365 * DAY_MS;
    let paid = 0;
    for (const row of body.data) {
        if (!isObject(row) || typeof row.ex_dividend_date !== 'string') continue;
        const exDate = Date.parse(`${row.ex_dividend_date}T00:00:00Z`);
        const amount = toNumber(row.amount);
        if (!Number.isFinite(exDate) || amount === null || amount <= 0) continue;
        // Declared but not yet ex-dividend doesn't count: TTM means paid, like the other sources' trailing figures
        if (exDate > since && exDate <= now.getTime()) paid += amount;
    }
    return (paid / price) * 100;
}

export type FinancialYear = {
    fiscalDate: string;
    revenue: number | null;
    grossProfit: number | null;
    operatingIncome: number | null;
    netIncome: number | null;
    eps: number | null;
};

export type Financials = {
    source: Exclude<FundamentalsSource, 'finnhub'>;
    currency: string;
    years: FinancialYear[];
};

export const FINANCIAL_YEARS = 4;

const newestFirst = (years: FinancialYear[]) =>
    years
        .filter((year) => /^\d{4}-\d{2}-\d{2}$/.test(year.fiscalDate))
        .filter((year) => year.revenue !== null || year.netIncome !== null)
        .sort((a, b) => b.fiscalDate.localeCompare(a.fiscalDate))
        .slice(0, FINANCIAL_YEARS);

const currencyOf = (value: unknown) => (typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : 'USD');

// Twelve Data /income_statement?period=annual
export function twelveDataFinancials(body: unknown): Financials | null {
    if (!isObject(body) || !Array.isArray(body.income_statement)) return null;
    const years = newestFirst(body.income_statement.filter(isObject).map((row) => ({
        fiscalDate: String(row.fiscal_date ?? ''),
        revenue: toNumber(row.sales),
        grossProfit: toNumber(row.gross_profit),
        operatingIncome: toNumber(row.operating_income),
        netIncome: toNumber(row.net_income),
        eps: toNumber(row.eps_diluted) ?? toNumber(row.eps_basic),
    })));
    if (years.length === 0) return null;
    return { source: 'twelvedata', currency: currencyOf(isObject(body.meta) ? body.meta.currency : undefined), years };
}

// Alpha Vantage INCOME_STATEMENT: every figure is a string, "None" when missing, and there is no EPS
export function alphaVantageFinancials(body: unknown): Financials | null {
    if (!isObject(body) || !Array.isArray(body.annualReports)) return null;
    const reports = body.annualReports.filter(isObject);
    const years = newestFirst(reports.map((row) => ({
        fiscalDate: String(row.fiscalDateEnding ?? ''),
        revenue: toNumber(row.totalRevenue),
        grossProfit: toNumber(row.grossProfit),
        operatingIncome: toNumber(row.operatingIncome),
        netIncome: toNumber(row.netIncome),
        eps: null,
    })));
    if (years.length === 0) return null;
    return { source: 'alphavantage', currency: currencyOf(reports[0]?.reportedCurrency), years };
}

// 391035000000 → "$391.04B" (or the locale's own compact form); null → "—"
export function formatCompactMoney(value: number | null, currency: string, locale = 'en'): string {
    if (value === null) return '—';
    try {
        return new Intl.NumberFormat(locale, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 2 }).format(value);
    } catch {
        return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
    }
}

// Net income over revenue, in percent; null when either is missing or revenue isn't positive
export function netMargin(year: FinancialYear): number | null {
    if (year.revenue === null || year.netIncome === null || year.revenue <= 0) return null;
    return (year.netIncome / year.revenue) * 100;
}
