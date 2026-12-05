import { getTranslations } from 'next-intl/server';
import { formatCents } from '@/lib/ledger/money';
import type { LedgerValue } from '@/lib/ledger/value';
import type { LedgerPrices } from '@/lib/ledger/prices';

const tone = (n: number | null) => (n === null || n === 0 ? '' : n > 0 ? 'text-up' : 'text-down');
const signed = (n: number) => `${n > 0 ? '+' : ''}${formatCents(n)}`;
const pct = (n: number | null) => (n === null ? '' : `${n > 0 ? '+' : ''}${(n * 100).toFixed(2)}%`);
const money = (n: number | null) => (n === null ? '—' : formatCents(n));

// Holdings valued at the last complete session's close (Tiingo): shares, close, market value, average cost,
// unrealized gain and the distributions each one has paid after withholding. Totals and the whole account
// underneath. Finnhub's live price is only a small "intraday" line under the close.
export default async function ValueTable({ value, prices }: { value: LedgerValue; prices: Pick<LedgerPrices, 'asOf' | 'intraday' | 'stale'> }) {
    const t = await getTranslations('LedgerPage');
    const v = value.totals;
    const th = 'px-3.5 py-2 font-medium';
    const td = 'px-3.5 py-2.5 align-top';
    const totalPct = v.unrealizedCents !== null && v.costCents > 0 ? v.unrealizedCents / v.costCents : null;
    const summary: [string, string, string][] = [
        [t('cash'), formatCents(value.cashCents), ''],
        [t('value.accountValue'), money(v.accountValueCents), ''],
        [t('value.deposits'), formatCents(value.depositsCents), ''],
        [t('value.totalGain'), v.totalGainCents === null ? '—' : signed(v.totalGainCents), tone(v.totalGainCents)],
        [t('value.realized'), signed(v.realizedCents), tone(v.realizedCents)],
        [t('value.withholding'), formatCents(-v.withholdingCents), ''],
    ];

    return (
        <div className="text-[14px] tabular-nums">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[640px]">
                    <thead className="text-[12.5px] text-faint">
                        <tr>
                            <th className={`${th} text-start`}>{t('symbol')}</th>
                            <th className={`${th} text-end`}>{t('shares')}</th>
                            <th className={`${th} text-end`}>{t('value.price')}</th>
                            <th className={`${th} text-end`}>{t('value.marketValue')}</th>
                            <th className={`${th} text-end`}>{t('value.cost')}</th>
                            <th className={`${th} text-end`}>{t('value.unrealized')}</th>
                            <th className={`${th} text-end`}>{t('value.distributions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {value.positions.map((p) => (
                            <tr key={p.symbol} className={`border-t border-line ${p.qty === 0 ? 'text-faint' : ''}`}>
                                <td className={`${td} font-semibold`}>{p.symbol}</td>
                                <td className={`${td} text-end`}>{p.qty}</td>
                                <td className={`${td} text-end`}>
                                    {p.price === null ? '—' : `$${p.price.toFixed(2)}`}
                                    {prices.stale.includes(p.symbol) && <span className="ms-0.5 text-down" title={t('value.staleHint')}>*</span>}
                                    {prices.asOf[p.symbol] && <div className="text-[12px] text-faint">{t('value.closeOf', { date: prices.asOf[p.symbol].slice(5) })}</div>}
                                    {p.qty !== 0 && prices.intraday[p.symbol] != null && (
                                        <div className="text-[12px] text-faint">{t('value.intraday', { price: `$${prices.intraday[p.symbol]!.toFixed(2)}` })}</div>
                                    )}
                                </td>
                                <td className={`${td} text-end`}>{money(p.marketValueCents)}</td>
                                <td className={`${td} text-end`}>
                                    {formatCents(p.costCents)}
                                    {p.qty > 0 && <div className="text-[12px] text-faint">{t('value.avg', { price: `$${(p.costCents / 100 / p.qty).toFixed(4)}` })}</div>}
                                </td>
                                <td className={`${td} text-end ${tone(p.unrealizedCents)}`}>
                                    {p.unrealizedCents === null ? '—' : signed(p.unrealizedCents)}
                                    <div className="text-[12px]">{pct(p.unrealizedPct)}</div>
                                </td>
                                <td className={`${td} text-end`}>
                                    {formatCents(p.distributionsNetCents)}
                                    {p.withholdingCents !== 0 && (
                                        <div className="text-[12px] text-faint">
                                            {t('value.grossTax', { gross: formatCents(p.distributionsGrossCents), tax: formatCents(-p.withholdingCents) })}
                                        </div>
                                    )}
                                </td>
                            </tr>
                        ))}
                        <tr className="border-t border-line font-semibold">
                            <td className={td} colSpan={3}>{t('value.total')}</td>
                            <td className={`${td} text-end`}>{money(v.marketValueCents)}</td>
                            <td className={`${td} text-end`}>{formatCents(v.costCents)}</td>
                            <td className={`${td} text-end ${tone(v.unrealizedCents)}`}>
                                {v.unrealizedCents === null ? '—' : signed(v.unrealizedCents)}
                                <div className="text-[12px] font-normal">{pct(totalPct)}</div>
                            </td>
                            <td className={`${td} text-end`}>{formatCents(v.distributionsNetCents)}</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line px-3.5 py-3 text-[13px] sm:grid-cols-3">
                {summary.map(([label, val, cls]) => (
                    <div key={label} className="flex flex-col">
                        <dt className="text-faint">{label}</dt>
                        <dd className={`font-semibold ${cls}`}>{val}</dd>
                    </div>
                ))}
            </dl>
            <p className="px-3.5 pb-3 text-[12px] text-faint">
                {t('value.closeNote')}
                {value.missingPrices.length > 0 && ` ${t('value.noPrice', { symbols: value.missingPrices.join(', ') })}`}
                {prices.stale.length > 0 && ` * ${t('value.staleHint')}`}
            </p>
        </div>
    );
}
