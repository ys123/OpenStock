import { Suspense } from "react";
import { CandlestickChart } from "lucide-react";
import { getTranslations } from "next-intl/server";
import StockHeader, { StockHeaderSkeleton } from "@/components/stocks/StockHeader";
import StockChart, { StockChartSkeleton } from "@/components/stocks/StockChart";
import Panel from "@/components/Panel";
import { getEtfProfile, getFinancials, hasFinancialsSource } from '@/lib/actions/fundamentals.actions';
import { SOURCE_NAMES } from '@/lib/actions/fundamentals.helpers';
import FinancialsTable from "@/components/stocks/FinancialsTable";
import { EtfFactsCard, EtfHoldingsCard } from "@/components/stocks/EtfProfileCards";
import { isFund } from '@/lib/market/is-fund';
import DividendsCard from "@/components/stocks/DividendsCard";
import { getDividendSummary } from '@/lib/actions/dividends.actions';
import { hasFinnhubCompanyData } from '@/lib/markets';
import FocusNotice from '@/components/FocusNotice';
import { getFocusMode } from '@/lib/actions/behavior.actions';
import StockPlanPanel from '@/components/stocks/StockPlanPanel';
import { getStockPanel } from '@/lib/actions/stock-plan.actions';
import { getTradingViewExchange } from '@/lib/actions/finnhub.actions';
import { formatSymbolForTradingView, isChartEmbeddable, qualifyTradingViewSymbol, tradingViewSymbolUrl } from '@/lib/utils';

const scriptUrl = `https://s3.tradingview.com/external-embedding/embed-widget-`;

// Payout history from Tiingo's daily bars (divCash on each ex-date). Outside the US we can't tell "no dividend" from
// "no data", so show nothing.
async function Dividends({ symbol }: { symbol: string }) {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const [summary, t] = await Promise.all([getDividendSummary(symbol), getTranslations('StockPage')]);
    if (!summary) return null;
    return (
        <Panel title={t('dividendsTitle')} sub={t('viaSource', { source: 'Tiingo' })}>
            <DividendsCard summary={summary} />
        </Panel>
    );
}

// R26: "my plan" at the bottom: the stock plan (part of the investment policy) and the reason card. US stocks only.
async function MyPlan({ symbol }: { symbol: string }) {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const [panel, t] = await Promise.all([getStockPanel(symbol).catch(() => null), getTranslations('StockPlan')]);
    if (!panel) return null;
    return (
        <Panel id="my-plan" title={t('title')} sub={t('sub')}>
            <StockPlanPanel panel={panel} />
        </Panel>
    );
}

// Annual income statement from Alpha Vantage (cached a day) when a key is set and it has the data; nothing otherwise
async function Financials({ symbol }: { symbol: string }) {
    const financials = await hasFinancialsSource() ? await getFinancials(symbol) : null;
    if (!financials) return null;
    const t = await getTranslations('StockPage');
    return (
        <Panel title={t('financialsTitle')} sub={t('financialsTableSub', { source: SOURCE_NAMES[financials.source] })}>
            <FinancialsTable financials={financials} />
        </Panel>
    );
}

// Fundamentals: an ETF gets its top holdings (incl. option legs) beside fund facts and sector weights (Alpha Vantage
// ETF_PROFILE, cached a week); a stock gets its annual income statement (Alpha Vantage, cached a day).
async function FundamentalsBand({ symbol }: { symbol: string }) {
    const isEtf = await isFund(symbol);
    if (!isEtf) return <Financials symbol={symbol} />;
    const etf = await getEtfProfile(symbol);
    if (!etf) return null;
    const e = await getTranslations('EtfProfile');
    return (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
            <Panel title={e('holdingsTitle')} sub={e('holdingsSub')}>
                <EtfHoldingsCard profile={etf} />
            </Panel>
            <Panel title={e('factsTitle')} sub={e('viaAlphaVantage')}>
                <EtfFactsCard profile={etf} />
            </Panel>
        </div>
    );
}

// A bare US ticker lets TradingView pick the listing itself, and for some tickers it picks another market's
// instrument, so the chart no longer matches the Finnhub price in the header. Pin it to the venue Finnhub lists
// (ANT → NASDAQ:ANT, SPY → AMEX:SPY); unknown venues and non-US symbols keep their symbol.
async function QualifiedStockChart({ symbol, tvSymbol }: { symbol: string; tvSymbol: string }) {
    const exchange = await getTradingViewExchange(symbol);
    return <StockChart tvSymbol={qualifyTradingViewSymbol(tvSymbol, exchange)} scriptUrl={`${scriptUrl}advanced-chart.js`} />;
}

// The stock page holds only what a buy decision needs: the header with the live price, one price chart, dividends,
// and the fund's holdings or the company's income statement. No technical indicators, sentiment or scored news.
export default async function StockDetails({ params }: StockDetailsPageProps) {
    const { symbol: rawSymbol } = await params;
    const symbol = decodeURIComponent(rawSymbol).toUpperCase();
    const tvSymbol = formatSymbolForTradingView(symbol);
    const t = await getTranslations('StockPage');

    if (await getFocusMode()) {
        return (
            <>
                <header className="page-head"><div><h1 className="page-title mono">{symbol}</h1></div></header>
                <FocusNotice />
            </>
        );
    }

    return (
        <>
            <Suspense fallback={<StockHeaderSkeleton />}>
                <StockHeader symbol={symbol} />
            </Suspense>

            <div className="flex flex-col gap-4">
                {isChartEmbeddable(tvSymbol) ? (
                    <Suspense fallback={<StockChartSkeleton />}>
                        <QualifiedStockChart symbol={symbol} tvSymbol={tvSymbol} />
                    </Suspense>
                ) : (
                    // TradingView refuses this exchange's chart in embeds; say so instead of showing its error
                    <Panel title={t('chartTitle')} sub={t('chartUnavailableSub')}>
                        <div className="empty-state py-14">
                            <span className="empty-icon"><CandlestickChart className="size-5" /></span>
                            <h3>{t('chartUnavailableTitle')}</h3>
                            <p className="max-w-80 text-[13px]">
                                {t('chartUnavailableBody', { exchange: tvSymbol.split(':')[0] })}
                            </p>
                            <a href={tradingViewSymbolUrl(tvSymbol)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost mt-2">
                                {t('openOnTradingView')}
                            </a>
                        </div>
                    </Panel>
                )}

                <Suspense fallback={null}>
                    <Dividends symbol={symbol} />
                </Suspense>

                <Suspense fallback={null}>
                    <FundamentalsBand symbol={symbol} />
                </Suspense>

                <Suspense fallback={null}>
                    <MyPlan symbol={symbol} />
                </Suspense>
            </div>
        </>
    );
}
