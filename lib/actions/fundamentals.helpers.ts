// Pure parsing for the Alpha Vantage answers behind the financials table and the ETF holdings cards.
// No fetching and no keys here, so tests can feed recorded answers straight in.

export const ALPHA_VANTAGE_URL = 'https://www.alphavantage.co/query';

export type FundamentalsSource = 'alphavantage';

export const SOURCE_NAMES: Record<FundamentalsSource, string> = {
    alphavantage: 'Alpha Vantage',
};

// invalid: the key was refused. plan: the key works but this endpoint needs a paid plan. quota: daily allowance used
// up. burst: too many requests in the last second or minute. no-data: nothing for this symbol.
export type ProviderError = 'invalid' | 'plan' | 'quota' | 'burst' | 'no-data' | 'other';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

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

export type FinancialYear = {
    fiscalDate: string;
    revenue: number | null;
    grossProfit: number | null;
    operatingIncome: number | null;
    netIncome: number | null;
    eps: number | null;
};

export type Financials = {
    source: FundamentalsSource;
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

// ---- ETF profile (Alpha Vantage ETF_PROFILE, free plan) ----

export type EtfHolding = { symbol: string | null; name: string; weight: number };
export type EtfSector = { name: string; weight: number };

export type EtfProfile = {
    source: 'alphavantage';
    netAssets: number | null;
    expenseRatio: number | null; // percent: 0.68 = 0.68%
    turnover: number | null; // percent
    inceptionDate: string | null;
    leveraged: boolean | null;
    asOf: string | null;
    holdings: EtfHolding[]; // stocks and funds, heaviest first, cash and option legs left out
    options: EtfHolding[]; // option legs (written calls show a negative weight), largest exposure first
    cash: EtfHolding[]; // cash, money market and "other assets", in the fund's order
    holdingsCount: number;
    sectors: EtfSector[]; // heaviest first, zero weights dropped
};

const NA = (value: unknown) => typeof value !== 'string' || value.trim() === '' || /^n\/?a$/i.test(value.trim());

// "NDX US 12/18/26 C29625", "SPX 01/16/2026 P5800", "XSP US 12/19/25 C600": underlying, expiry, call/put and strike
const OPTION_PATTERN = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\s+[CP]\s?\d/i;
// Cash lines the fund reports alongside its holdings
const CASH_PATTERN = /\b(CASH|US DOLLARS?|OTHER ASSETS|TREASURY OBLIG|MONEY MARKET|GOVT? (CASH|MMF)|LIABILITIES)\b/i;

export function isOptionHolding(name: string): boolean {
    return OPTION_PATTERN.test(name);
}

// "INFORMATION TECHNOLOGY" → "Information Technology"
export function titleCase(text: string): string {
    return text.toLowerCase().replace(/(^|[\s/&-])([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase());
}

// Alpha Vantage answers {} for a symbol that isn't an ETF, and weights are fractions as strings ("0.0867" = 8.67%)
export function alphaVantageEtfProfile(body: unknown): EtfProfile | null {
    if (!isObject(body)) return null;
    const rawHoldings = Array.isArray(body.holdings) ? body.holdings.filter(isObject) : [];
    const rawSectors = Array.isArray(body.sectors) ? body.sectors.filter(isObject) : [];
    const netAssets = toNumber(body.net_assets);
    if (rawHoldings.length === 0 && rawSectors.length === 0 && netAssets === null) return null;

    const percent = (value: unknown) => {
        const fraction = toNumber(value);
        return fraction === null ? null : fraction * 100;
    };
    const holdings: EtfHolding[] = [];
    const options: EtfHolding[] = [];
    const cash: EtfHolding[] = [];
    for (const row of rawHoldings) {
        const weight = percent(row.weight);
        if (weight === null) continue;
        const symbol = NA(row.symbol) ? null : String(row.symbol).trim();
        const description = NA(row.description) ? null : titleCase(String(row.description).trim());
        const raw = NA(row.description) ? '' : String(row.description);
        if (isOptionHolding(raw)) options.push({ symbol: null, name: raw.trim(), weight });
        else if (CASH_PATTERN.test(raw) || (symbol && /XX$/.test(symbol))) cash.push({ symbol, name: description ?? symbol ?? '', weight });
        else if (symbol || description) holdings.push({ symbol, name: description ?? symbol ?? '', weight });
    }
    holdings.sort((a, b) => b.weight - a.weight);
    options.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));

    const sectors = rawSectors
        .map((row) => ({ name: NA(row.sector) ? '' : titleCase(String(row.sector)), weight: percent(row.weight) ?? 0 }))
        .filter((sector) => sector.name && sector.weight > 0)
        .sort((a, b) => b.weight - a.weight);

    const leveraged = typeof body.leveraged === 'string' ? (/^yes$/i.test(body.leveraged) ? true : /^no$/i.test(body.leveraged) ? false : null) : null;
    const date = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
    const expense = percent(body.net_expense_ratio);
    const turnover = percent(body.portfolio_turnover);

    return {
        source: 'alphavantage',
        netAssets: netAssets !== null && netAssets > 0 ? netAssets : null,
        expenseRatio: expense !== null && expense >= 0 && expense < 20 ? expense : null,
        turnover: turnover !== null && turnover >= 0 ? turnover : null,
        inceptionDate: date(body.inception_date),
        leveraged,
        asOf: date(body.last_updated),
        holdings,
        options,
        cash,
        holdingsCount: holdings.length,
        sectors,
    };
}
