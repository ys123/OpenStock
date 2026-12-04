import { Suspense } from "react";
import { CandlestickChart } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import TradingViewWidget from "@/components/TradingViewWidget";
import StockHeader, { StockHeaderSkeleton } from "@/components/stocks/StockHeader";
import StockSentimentCard from "@/components/stocks/StockSentimentCard";
import AlphaiNewsCard from "@/components/stocks/AlphaiNewsCard";
import StockChart from "@/components/stocks/StockChart";
import Panel from "@/components/Panel";
import {
    TECHNICAL_ANALYSIS_WIDGET_CONFIG,
    COMPANY_PROFILE_WIDGET_CONFIG,
    COMPANY_FINANCIALS_WIDGET_CONFIG,
} from "@/lib/constants";
import { getStockSentimentInsights } from '@/lib/actions/adanos.actions';
import { getAlphaiTickerNews } from '@/lib/actions/alphai.actions';
import { getTradingViewExchange, isUsEtp } from '@/lib/actions/finnhub.actions';
import { getDividendYield, getEtfProfile, getFinancials, hasFinancialsSource } from '@/lib/actions/fundamentals.actions';
import { SOURCE_NAMES } from '@/lib/actions/fundamentals.helpers';
import FinancialsTable from "@/components/stocks/FinancialsTable";
import { EtfFactsCard, EtfHoldingsCard } from "@/components/stocks/EtfProfileCards";
import { ETF_BASKET } from '@/lib/etf/basket';
import DividendsCard from "@/components/stocks/DividendsCard";
import { getDividendSummary } from '@/lib/actions/dividends.actions';
import { isYahooSymbol } from '@/lib/yahoo';
import { hasFinnhubCompanyData } from '@/lib/markets';
import { formatSymbolForTradingView, isChartEmbeddable, qualifyTradingViewSymbol, tradingViewSymbolUrl } from '@/lib/utils';
import type { Locale } from '@/i18n/config';

const scriptUrl = `https://s3.tradingview.com/external-embedding/embed-widget-`;

async function Sentiment({ symbol }: { symbol: string }) {
    const [insight, t] = await Promise.all([getStockSentimentInsights(symbol), getTranslations('StockPage')]);
    if (!insight) return null;
    return (
        <Panel title={t('sentimentTitle')} sub={t('sentimentSub')}>
            <StockSentimentCard insight={insight} />
        </Panel>
    );
}

async function AlphaiNews({ symbol }: { symbol: string }) {
    const [news, t] = await Promise.all([getAlphaiTickerNews(symbol), getTranslations('StockPage')]);
    if (!news) return null;
    return (
        <Panel title={t('alphaiNewsTitle')} sub={t('alphaiNewsSub')}>
            <AlphaiNewsCard news={news} />
        </Panel>
    );
}

// Payout history from Yahoo, else Tiingo (pay dates and declared dividends from Business Quant when a key is set); the old
// single yield figure from the key providers only when neither answers.
async function Dividends({ symbol }: { symbol: string }) {
    // Outside the US and the Yahoo-priced exchanges we can't tell "no dividend" from "no data", so show nothing
    if (!hasFinnhubCompanyData(symbol) && !isYahooSymbol(symbol)) return null;
    const [summary, t] = await Promise.all([getDividendSummary(symbol), getTranslations('StockPage')]);
    if (!summary) return <DividendYield symbol={symbol} />;
    const source = summary.source === 'yahoo' ? 'Yahoo Finance' : SOURCE_NAMES[summary.source];
    const sub = summary.check
        ? summary.check.agrees
            ? t('dividendsChecked', { source })
            : t('dividendsMismatch', { source, amount: summary.check.ttmAmount.toFixed(2) })
        : t('viaSource', { source });
    return (
        <Panel title={t('dividendsTitle')} sub={sub}>
            <DividendsCard summary={summary} />
        </Panel>
    );
}

async function DividendYield({ symbol }: { symbol: string }) {
    if (!hasFinnhubCompanyData(symbol)) return null;
    const [dividendYield, t] = await Promise.all([getDividendYield(symbol), getTranslations('StockPage')]);
    return (
        <Panel
            title={t('dividendYieldTitle')}
            sub={dividendYield ? t('viaSource', { source: SOURCE_NAMES[dividendYield.source] }) : undefined}
            // Sits beside Technicals and stretches to its height, so it reads as a tile rather than a strip over a hole
            bodyClassName="flex flex-1 items-center justify-center p-6"
        >
            <p className="num text-4xl font-semibold text-foreground">
                {dividendYield ? `${dividendYield.value.toFixed(2)}%` : "—"}
            </p>
        </Panel>
    );
}

async function FinancialsWidget({ tvSymbol, locale }: { tvSymbol: string; locale: Locale }) {
    const t = await getTranslations('StockPage');
    return (
        <Panel title={t('financialsTitle')} sub={t('financialsSub')}>
            <TradingViewWidget
                scriptUrl={`${scriptUrl}financials.js`}
                config={COMPANY_FINANCIALS_WIDGET_CONFIG(tvSymbol, locale)}
                height={500}
            />
        </Panel>
    );
}

// Our own table from Twelve Data, Business Quant or Alpha Vantage when a key is set and has the data; TradingView's widget otherwise
async function Financials({ symbol, tvSymbol, locale }: { symbol: string; tvSymbol: string; locale: Locale }) {
    const financials = await hasFinancialsSource() ? await getFinancials(symbol) : null;
    if (!financials) return <FinancialsWidget tvSymbol={tvSymbol} locale={locale} />;
    const t = await getTranslations('StockPage');
    return (
        <Panel title={t('financialsTitle')} sub={t('financialsTableSub', { source: SOURCE_NAMES[financials.source] })}>
            <FinancialsTable financials={financials} />
        </Panel>
    );
}

// The technical-analysis widget refuses bare US tickers ("Permission denied"), so it gets NASDAQ:AAPL, AMEX:SPY, ...
async function Technicals({ symbol, tvSymbol, locale }: { symbol: string; tvSymbol: string; locale: Locale }) {
    const exchange = await getTradingViewExchange(symbol);
    return <TechnicalsPanel tvSymbol={qualifyTradingViewSymbol(tvSymbol, exchange)} locale={locale} />;
}

async function TechnicalsPanel({ tvSymbol, locale, loading }: { tvSymbol: string; locale: Locale; loading?: boolean }) {
    const t = await getTranslations('StockPage');
    return (
        <Panel title={t('technicalsTitle')} sub={t('technicalsSub')} bodyClassName="flex-1">
            {loading ? (
                <div style={{ height: 400 }} />
            ) : (
                <TradingViewWidget
                    scriptUrl={`${scriptUrl}technical-analysis.js`}
                    config={TECHNICAL_ANALYSIS_WIDGET_CONFIG(tvSymbol, locale)}
                    height={400}
                />
            )}
        </Panel>
    );
}

// Third band. An ETF has no income statement and TradingView's profile shows dashes for one, so with Alpha Vantage
// data it gets top holdings (incl. option legs) beside fund facts and sector weights; everything else, and an ETF
// without that data, keeps Financials beside the Profile widget.
async function FundamentalsBand({ symbol, tvSymbol, locale, loading }: { symbol: string; tvSymbol: string; locale: Locale; loading?: boolean }) {
    const t = await getTranslations('StockPage');
    const isEtf = !loading && ((ETF_BASKET as readonly string[]).includes(symbol) || await isUsEtp(symbol));
    const etf = isEtf ? await getEtfProfile(symbol) : null;
    if (etf) {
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
    return (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
            {loading ? (
                <Panel title={t('financialsTitle')} sub={t('financialsSub')}><div style={{ height: 500 }} /></Panel>
            ) : (
                <Suspense fallback={<Panel title={t('financialsTitle')} sub={t('financialsSub')}><div style={{ height: 500 }} /></Panel>}>
                    <Financials symbol={symbol} tvSymbol={tvSymbol} locale={locale} />
                </Suspense>
            )}
            <Panel title={t('profileTitle')} sub={t('profileSub')}>
                {loading ? (
                    <div style={{ height: 500 }} />
                ) : (
                    <TradingViewWidget
                        scriptUrl={`${scriptUrl}symbol-profile.js`}
                        config={COMPANY_PROFILE_WIDGET_CONFIG(tvSymbol, locale)}
                        height={500}
                    />
                )}
            </Panel>
        </div>
    );
}

// Charts come straight from TradingView (live, no quota); only the header waits on Finnhub, and it streams.
export default async function StockDetails({ params }: StockDetailsPageProps) {
    const { symbol: rawSymbol } = await params;
    const symbol = decodeURIComponent(rawSymbol).toUpperCase();
    const tvSymbol = formatSymbolForTradingView(symbol);
    const [t, locale] = await Promise.all([getTranslations('StockPage'), getLocale()]);

    return (
        <>
            <Suspense fallback={<StockHeaderSkeleton />}>
                <StockHeader symbol={symbol} />
            </Suspense>

            {/* Bands, each wide enough for what it holds: the chart across the full width (a side rail beside it either
                ran far below it or left a hole under it, depending on which cards had data), then dividends beside
                technicals, then sentiment beside scored news, then the fundamentals. Two-card bands use auto-fit, so a
                card without data leaves no empty track, and they stack on narrow screens. */}
            <div className="flex flex-col gap-4">
                {isChartEmbeddable(tvSymbol) ? (
                    <StockChart tvSymbol={tvSymbol} scriptUrl={`${scriptUrl}advanced-chart.js`} />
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

                <div className="grid gap-4 lg:grid-cols-[repeat(auto-fit,minmax(min(100%,380px),1fr))]">
                    <Suspense fallback={null}>
                        <Dividends symbol={symbol} />
                    </Suspense>
                    <Suspense fallback={<TechnicalsPanel tvSymbol={tvSymbol} locale={locale} loading />}>
                        <Technicals symbol={symbol} tvSymbol={tvSymbol} locale={locale} />
                    </Suspense>
                </div>

                {/* auto-fit drops the empty track, so a lone card (or none) leaves no gap */}
                <div className="grid items-start gap-4 lg:grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))]">
                    <Suspense fallback={null}>
                        <Sentiment symbol={symbol} />
                    </Suspense>
                    <Suspense fallback={null}>
                        <AlphaiNews symbol={symbol} />
                    </Suspense>
                </div>

                <Suspense fallback={<FundamentalsBand symbol={symbol} tvSymbol={tvSymbol} locale={locale} loading />}>
                    <FundamentalsBand symbol={symbol} tvSymbol={tvSymbol} locale={locale} />
                </Suspense>
            </div>
        </>
    );
}
