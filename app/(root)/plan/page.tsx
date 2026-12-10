import { getTranslations } from 'next-intl/server';
import Calculator from '@/components/calculator/Calculator';
import StockOrders from '@/components/calculator/StockOrders';
import { getStockCards } from '@/lib/actions/stock-plan.actions';
import { getStockShare } from '@/lib/actions/reminders.actions';
import StockShareLine from '@/components/calculator/StockShareLine';

export async function generateMetadata() {
    const t = await getTranslations('Calculator');
    return { title: `${t('metaTitle')} | OpenStock` };
}

// This week's order: the ETF card on top, then one card per stock with a plan (R26), then the stock share against
// the reference share when one is set (R39)
export default async function PlanPage() {
    const [stocks, share] = await Promise.all([getStockCards(), getStockShare()]);
    return (
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-6">
            <Calculator />
            <StockOrders cards={stocks} />
            {share && <StockShareLine view={share} />}
        </div>
    );
}
