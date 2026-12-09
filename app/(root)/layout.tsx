import { getSession } from "@/lib/better-auth/auth";
import { redirect } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import HtmlLang from "@/components/HtmlLang";
import AppShell from "@/components/shell/AppShell";
import PageViewBeacon from "@/components/PageViewBeacon";
import { searchStocks } from "@/lib/actions/finnhub.actions";

const Layout = async ({ children }: { children: React.ReactNode }) => {
    const session = await getSession();

    if (!session?.user) redirect('/sign-in');

    const user = {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
    }

    const [initialStocks, locale] = await Promise.all([
        searchStocks(),
        getLocale(),
    ]);

    return (
        <NextIntlClientProvider>
            <HtmlLang locale={locale} />
            <PageViewBeacon />
            <AppShell
                user={user}
                initialStocks={initialStocks}
            >
                {children}
            </AppShell>
        </NextIntlClientProvider>
    )
}
export default Layout
