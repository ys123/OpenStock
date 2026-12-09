import { getTranslations } from 'next-intl/server';
import Calculator from '@/components/calculator/Calculator';
import StockOrders from '@/components/calculator/StockOrders';
import { getStockCards } from '@/lib/actions/stock-plan.actions';

export async function generateMetadata() {
    const t = await getTranslations('Calculator');
    return { title: `${t('metaTitle')} | OpenStock` };
}

// This week's order: the ETF card on top, then one card per stock with a plan (R26)
export default async function PlanPage() {
    const stocks = await getStockCards();
    return (
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-6">
            <Calculator />
            <StockOrders cards={stocks} />
        </div>
    );
}
