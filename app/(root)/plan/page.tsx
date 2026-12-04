import { getTranslations } from 'next-intl/server';
import Calculator from '@/components/calculator/Calculator';

export async function generateMetadata() {
    const t = await getTranslations('Calculator');
    return { title: `${t('metaTitle')} | OpenStock` };
}

export default function PlanPage() {
    return (
        <div className="mx-auto w-full max-w-[640px]">
            <Calculator />
        </div>
    );
}
