'use client';

import { useLocale, useTranslations } from "next-intl";
import TradingViewWidget from "@/components/TradingViewWidget";
import Panel from "@/components/Panel";
import { CANDLE_CHART_WIDGET_CONFIG } from "@/lib/constants";

const CHART_HEIGHT = 560;

// R21: price only, daily. No indicator menu and no indicators kept per browser: VWAP, RSI, MACD and the rest are
// timing signals, and after costs none of them beat buying on the plan.
export default function StockChart({ tvSymbol, scriptUrl }: { tvSymbol: string; scriptUrl: string }) {
    const t = useTranslations('StockChart');
    const tw = useTranslations('TradingViewWidget');
    const locale = useLocale();
    return (
        <Panel title={t('title')} sub={t('sub')}>
            <TradingViewWidget scriptUrl={scriptUrl} config={CANDLE_CHART_WIDGET_CONFIG(tvSymbol, locale)} height={CHART_HEIGHT} allowExpand
                labels={{ fullScreen: tw('fullScreen'), exitFullScreen: tw('exitFullScreen'), exitFullScreenHint: tw('exitFullScreenHint') }} />
        </Panel>
    );
}

// Holds the chart's place while the page looks up the listing's exchange (one cached download a day)
export function StockChartSkeleton() {
    const t = useTranslations('StockChart');
    return (
        <Panel title={t('title')} sub={t('sub')}>
            <div style={{ height: CHART_HEIGHT }} className="animate-pulse rounded-lg bg-hover/60" aria-busy="true" />
        </Panel>
    );
}
