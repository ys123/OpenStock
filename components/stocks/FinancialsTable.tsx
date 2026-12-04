import { getLocale, getTranslations } from "next-intl/server";
import { formatCompactMoney, netMargin, type FinancialYear, type Financials } from "@/lib/actions/fundamentals.helpers";

type Row = { label: string; value: (year: FinancialYear) => string };

// Annual income statement from Twelve Data, Business Quant or Alpha Vantage: one column per fiscal year, newest on the left
export default async function FinancialsTable({ financials }: { financials: Financials }) {
    const [t, locale] = await Promise.all([getTranslations('StockPage'), getLocale()]);
    const money = (value: number | null) => formatCompactMoney(value, financials.currency, locale);
    const rows: Row[] = [
        { label: t('revenue'), value: (y) => money(y.revenue) },
        { label: t('grossProfit'), value: (y) => money(y.grossProfit) },
        { label: t('operatingIncome'), value: (y) => money(y.operatingIncome) },
        { label: t('netIncome'), value: (y) => money(y.netIncome) },
        { label: t('netMargin'), value: (y) => { const m = netMargin(y); return m === null ? '—' : `${m.toFixed(1)}%`; } },
    ];
    // Alpha Vantage's statement has no EPS; leave the row out rather than show a line of dashes
    if (financials.years.some((y) => y.eps !== null)) {
        rows.push({ label: t('epsDiluted'), value: (y) => (y.eps === null ? '—' : y.eps.toFixed(2)) });
    }

    return (
        <div className="overflow-x-auto rounded-[14px]">
            <table className="data-table">
                <thead>
                    <tr>
                        <th>{t('fiscalYear')}</th>
                        {financials.years.map((y) => <th key={y.fiscalDate} className="is-num">{y.fiscalDate.slice(0, 7)}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.label}>
                            <td className="text-muted-foreground">{row.label}</td>
                            {financials.years.map((y) => <td key={y.fiscalDate} className="is-num font-semibold text-foreground">{row.value(y)}</td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
