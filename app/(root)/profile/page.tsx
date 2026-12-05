import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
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
import { getApiKeyStatus } from "@/lib/actions/api-keys.actions";
import { getMarketDataStatus } from "@/lib/market/data-status";
import { getLedgerSummary } from "@/lib/actions/ledger.actions";
import { getIbkrStatus } from "@/lib/actions/ibkr.actions";

export async function generateMetadata() {
    const t = await getTranslations('ProfilePage');
    return { title: `${t('metaTitle')} | OpenStock` };
}

export default async function ProfilePage() {
    const session = await getSession();
    if (!session?.user) redirect('/sign-in');
    const { user } = session;
    const t = await getTranslations('ProfilePage');

    const methodLabels: Record<string, string> = {
        credential: t('methodCredential'),
        google: 'Google',
        github: 'GitHub',
    };

    const [accounts, apiKeyStatus, marketDataStatus, ledgerSummary, focusMode, policy, secEmail, funding, ibkr] = await Promise.all([
        auth.api.listUserAccounts({ headers: await headers() }).catch(() => []),
        getApiKeyStatus(),
        getMarketDataStatus(user.id),
        getLedgerSummary(),
        getFocusMode(),
        getPolicyState(),
        getSecContactEmail(),
        getFundingState(),
        getIbkrStatus(),
    ]);
    const linked = new Set(accounts.map((a: { providerId: string }) => a.providerId));

    return (
        <>
            <section className="hatch">
                <div className="card flex items-center gap-4 p-5">
                    <span className="grid size-14 flex-none place-items-center rounded-full bg-brand-soft text-[22px] font-bold text-brand-ink">
                        {user.name?.[0]?.toUpperCase() ?? '?'}
                    </span>
                    <div className="min-w-0 flex-1">
                        <h1 dir="auto" className="truncate text-[22px] font-bold tracking-[-0.03em] rtl:text-right">{user.name}</h1>
                        <p className="truncate text-faint">{user.email}</p>
                    </div>
                </div>
            </section>

            {/* Two independent columns (R11), one under the other on narrow screens. Left: the plan and where its data
                comes from. Right: the account. Each column stacks its own cards, so a tall card never leaves a gap
                beside a short one. */}
            <div className="flex flex-col items-start gap-3 lg:flex-row">
                <div className="flex w-full min-w-0 flex-col gap-3 lg:flex-[3]">
                    <Panel id="policy" title={t('policyTitle')} sub={t('policySub')}>
                        <PolicyCard state={policy} />
                    </Panel>

                    <Panel id="funding-day" title={t('fundingTitle')}>
                        <FundingDayCard state={funding} />
                    </Panel>

                    <Panel id="broker-connection" title={t('brokerConnectionTitle')} sub={t('brokerConnectionSub')}>
                        <BrokerConnectionCard status={marketDataStatus} ledger={ledgerSummary} ibkr={ibkr} />
                    </Panel>

                    <Panel id="api-keys" title={t('apiKeysTitle')} sub={t('apiKeysSub')}>
                        <ApiKeysCard status={apiKeyStatus} />
                    </Panel>
                </div>

                <div className="flex w-full min-w-0 flex-col gap-3 lg:flex-[2] lg:max-w-[460px]">
                    <Panel title={t('detailsTitle')} sub={t('detailsSub')}>
                        <ProfileForm initial={{ name: user.name }} />
                    </Panel>

                    <Panel id="focus-mode" title={t('focusTitle')}>
                        <FocusModeCard initial={focusMode} />
                    </Panel>

                    <Panel id="sec-email" title={t('secEmailTitle')}>
                        <SecEmailCard initial={secEmail} />
                    </Panel>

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

                    {linked.has('credential') && (
                        <Panel title={t('passwordTitle')} sub={t('passwordSub')}>
                            <PasswordForm />
                        </Panel>
                    )}
                </div>
            </div>
        </>
    );
}
