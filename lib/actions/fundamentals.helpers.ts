// Pure parsing for the Twelve Data, Business Quant and Alpha Vantage answers behind the dividend yield and financials cards.
// No fetching and no keys here, so tests can feed recorded answers straight in.

export const TWELVE_DATA_URL = 'https://api.twelvedata.com';
export const ALPHA_VANTAGE_URL = 'https://www.alphavantage.co/query';
export const BUSINESS_QUANT_URL = 'https://data.businessquant.com';

export type FundamentalsSource = 'finnhub' | 'twelvedata' | 'businessquant' | 'tiingo' | 'alphavantage';

export const SOURCE_NAMES: Record<FundamentalsSource, string> = {
    finnhub: 'Finnhub',
    twelvedata: 'Twelve Data',
    businessquant: 'Business Quant',
    tiingo: 'Tiingo',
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

// Business Quant uses real HTTP statuses with { error: { code, message } }. An endpoint outside the plan may instead
// answer 200 with a sample for another symbol (VOO for any fund), flagged in metadata.preview: never show that.
export function businessQuantError(body: unknown, status = 200): ProviderError | null {
    const error = isObject(body) && isObject(body.error) ? body.error : null;
    if (error) {
        const message = typeof error.message === 'string' ? error.message : '';
        switch (error.code) {
            case 'missing_api_key':
            case 'invalid_api_key':
            case 'key_revoked': return 'invalid';
            case 'plan_required':
            case 'plan_expired': return 'plan';
            case 'rate_limited': return /minute|second/i.test(message) ? 'burst' : 'quota';
            case 'unknown_identifier':
            case 'not_found':
            case 'invalid_parameter': return 'no-data';
            default: return 'other';
        }
    }
    if (status === 401) return 'invalid';
    if (status === 403) return 'plan';
    if (status === 429) return 'quota';
    if (status === 404 || status === 400 || status === 422) return 'no-data';
    if (status >= 400 || !isObject(body)) return 'other';
    const metadata = isObject(body.metadata) ? body.metadata : null;
    if (metadata && isObject(metadata.preview) && metadata.preview.is_sample) return 'plan';
    return null;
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

// Business Quant /dividends (stocks and ETFs): the trailing-12-month dividend over today's price, in percent.
// Its own metadata.divyield is the fallback without a price; the docs call it a fraction but it answers percent
// (KO 2.24 with ttmdividend 2.10), so only values that can't be a fraction of a percent are trusted as percent.
export function businessQuantTtmYield(body: unknown, price: number | null | undefined): number | null {
    if (!isObject(body) || !isObject(body.metadata)) return null;
    const ttm = toNumber(body.metadata.ttmdividend);
    if (ttm !== null && ttm >= 0 && typeof price === 'number' && Number.isFinite(price) && price > 0) return (ttm / price) * 100;
    const reported = toNumber(body.metadata.divyield);
    return reported !== null && reported >= 0 && reported < 100 ? reported : null;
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

// Every line of a Business Quant statement, by slug without its "-annual" suffix: { revenue: { date → raw } }
function businessQuantLines(data: unknown): Map<string, Map<string, number>> {
    const lines = new Map<string, Map<string, number>>();
    if (!isObject(data)) return lines;
    for (const category of Object.values(data)) {
        if (!isObject(category) || !isObject(category.sections)) continue;
        for (const section of Object.values(category.sections)) {
            if (!isObject(section) || !isObject(section.metadata) || !Array.isArray(section.values)) continue;
            const slug = typeof section.metadata.slug === 'string' ? section.metadata.slug.replace(/-(annual|quarter|ttm)$/, '') : '';
            if (!slug) continue;
            const values = new Map<string, number>();
            for (const value of section.values) {
                if (!isObject(value) || !isObject(value.reportedValue)) continue;
                const date = String(value.date ?? '').slice(0, 10);
                const raw = toNumber(value.reportedValue.raw);
                if (raw !== null) values.set(date, raw);
            }
            lines.set(slug, values);
        }
    }
    return lines;
}

// Business Quant /statements?statement=IS&frequency=Annual. The free plan returns the latest two years.
export function businessQuantFinancials(body: unknown): Financials | null {
    if (!isObject(body) || !isObject(body.data)) return null;
    const lines = businessQuantLines(body.data);
    const first = (date: string, ...slugs: string[]) => {
        for (const slug of slugs) {
            const value = lines.get(slug)?.get(date);
            if (value !== undefined) return value;
        }
        return null;
    };
    const dates = new Set<string>();
    for (const values of lines.values()) for (const date of values.keys()) dates.add(date);
    const years = newestFirst([...dates].map((date) => ({
        fiscalDate: date,
        revenue: first(date, 'revenue'),
        grossProfit: first(date, 'gross-profit'),
        operatingIncome: first(date, 'operating-income'),
        netIncome: first(date, 'net-income-towards-common-stockholders', 'income-towards-parent-company', 'consolidated-net-income'),
        eps: first(date, 'eps-diluted', 'eps-basic'),
    })));
    if (years.length === 0) return null;
    return { source: 'businessquant', currency: currencyOf(isObject(body.metadata) ? body.metadata.currency : undefined), years };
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
