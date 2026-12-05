import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Bell, KeyRound, ShieldCheck, Star } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import Panel from "@/components/Panel";
import ProfileForm from "@/components/profile/ProfileForm";
import PasswordForm from "@/components/profile/PasswordForm";
import ApiKeysCard from "@/components/profile/ApiKeysCard";
import BrokerConnectionCard from "@/components/profile/BrokerConnectionCard";
import FocusModeCard from "@/components/profile/FocusModeCard";
import PolicyCard from "@/components/profile/PolicyCard";
import SecEmailCard from "@/components/profile/SecEmailCard";
import FundingDayCard from "@/components/profile/FundingDayCard";
import { getFundingState } from "@/lib/actions/funding.actions";
import { getSecContactEmail } from "@/lib/actions/events.actions";
import { getPolicyState } from "@/lib/actions/policy.actions";
import { getFocusMode } from "@/lib/actions/behavior.actions";
import { auth, getSession } from "@/lib/better-auth/auth";
import { getUserWatchlist } from "@/lib/actions/watchlist.actions";
import { getUserAlerts } from "@/lib/actions/alert.actions";
import { alertsEnabled } from "@/lib/market-data";
import { getApiKeyStatus } from "@/lib/actions/api-keys.actions";
import { getMarketDataStatus } from "@/lib/market/data-status";
import { getLedgerSummary } from "@/lib/actions/ledger.actions";

export async function generateMetadata() {
    const t = await getTranslations('ProfilePage');
    return { title: `${t('metaTitle')} | OpenStock` };
}

export default async function ProfilePage() {
    const session = await getSession();
    if (!session?.user) redirect('/sign-in');
    const { user } = session;
    const t = await getTranslations('ProfilePage');
    const locale = await getLocale();

    const methodLabels: Record<string, string> = {
        credential: t('methodCredential'),
        google: 'Google',
        github: 'GitHub',
    };

    const [accounts, watchlist, alerts, apiKeyStatus, marketDataStatus, ledgerSummary, focusMode, policy, secEmail, funding] = await Promise.all([
        auth.api.listUserAccounts({ headers: await headers() }).catch(() => []),
        getUserWatchlist(),
        getUserAlerts(),
        getApiKeyStatus(),
        getMarketDataStatus(user.id),
        getLedgerSummary(),
        getFocusMode(),
        getPolicyState(),
        getSecContactEmail(),
        getFundingState(),
    ]);
    const linked = new Set(accounts.map((a: { providerId: string }) => a.providerId));
    const activeAlerts = alerts.filter((a: { triggered?: boolean }) => !a.triggered).length;
    const memberSince = new Date(user.createdAt).toLocaleDateString(locale, { month: 'long', year: 'numeric' });

    const stats = [
        { label: t('statWatching'), value: watchlist.length, icon: Star },
        { label: alertsEnabled ? t('statActiveAlerts') : t('statPausedAlerts'), value: activeAlerts, icon: Bell },
        { label: t('statSignInMethods'), value: linked.size, icon: ShieldCheck },
    ];

    return (
        <>
            <section className="hatch">
                <div className="card flex flex-wrap items-center gap-4 p-5">
                    <span className="grid size-14 flex-none place-items-center rounded-full bg-brand-soft text-[22px] font-bold text-brand-ink">
                        {user.name?.[0]?.toUpperCase() ?? '?'}
                    </span>
                    <div className="min-w-0 flex-1">
                        <h1 dir="auto" className="truncate text-[22px] font-bold tracking-[-0.03em] rtl:text-right">{user.name}</h1>
                        <p className="truncate text-faint">{user.email} · {t('memberSince', { date: memberSince })}</p>
                    </div>
                </div>
                <div className="bento mt-[3px]">
                    {stats.map(({ label, value, icon: Icon }) => (
                        <div key={label} className="bento-tile col-span-4 gap-2.5 max-lg:col-span-12">
                            <div className="bento-head"><span className="bento-ico"><Icon /></span>{label}</div>
                            <p className="bento-value text-[26px]">{value}</p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Account: details on the left, sign-in and password on the right */}
            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
                <Panel title={t('detailsTitle')} sub={t('detailsSub')}>
                    <ProfileForm
                        initial={{
                            name: user.name,
                            country: user.country ?? 'US',
                            investmentGoals: user.investmentGoals ?? 'Growth',
                            riskTolerance: user.riskTolerance ?? 'Medium',
                            preferredIndustry: user.preferredIndustry ?? 'Technology',
                        }}
                    />
                </Panel>

                <div className="flex min-w-0 flex-col gap-3">
                    <Panel title={t('signInMethodsTitle')} sub={t('signInMethodsSub')}>
                        <ul className="row-list">
                            {[...linked].map((id) => (
                                <li key={id} className="flex items-center gap-3 px-3.5 py-3">
                                    <span className="bento-ico"><KeyRound /></span>
                                    <span className="flex-1 font-semibold">{methodLabels[id] ?? id}</span>
                                    <span className="pill is-up">{t('connected')}</span>
                                </li>
                            ))}
                        </ul>
                    </Panel>

                    <Panel id="focus-mode" title={t('focusTitle')}>
                        <FocusModeCard initial={focusMode} />
                    </Panel>

                    <Panel id="sec-email" title={t('secEmailTitle')}>
                        <SecEmailCard initial={secEmail} />
                    </Panel>

                    {linked.has('credential') && (
                        <Panel title={t('passwordTitle')} sub={t('passwordSub')}>
                            <PasswordForm />
                        </Panel>
                    )}
                </div>
            </div>

            <Panel id="policy" title={t('policyTitle')} sub={t('policySub')}>
                <PolicyCard state={policy} />
            </Panel>

            <Panel id="funding-day" title={t('fundingTitle')}>
                <FundingDayCard state={funding} />
            </Panel>

            {/* Data sources: their own full-width row, side by side on wide screens */}
            <div className="grid items-start gap-3 xl:grid-cols-2">
                <Panel id="broker-connection" title={t('brokerConnectionTitle')} sub={t('brokerConnectionSub')}>
                    <BrokerConnectionCard status={marketDataStatus} ledger={ledgerSummary} />
                </Panel>

                <Panel id="api-keys" title={t('apiKeysTitle')} sub={t('apiKeysSub')}>
                    <ApiKeysCard status={apiKeyStatus} />
                </Panel>
            </div>
        </>
    );
}
