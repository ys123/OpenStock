'use client';

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { BookOpen, Calculator, CandlestickChart, LayoutDashboard, LineChart, LogOut, Star } from "lucide-react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { signOut } from "@/lib/actions/auth.actions";
import { cn } from "@/lib/utils";

// Order (R20): overview, this week's order, ledger, review, watchlist last. R30: the watch page under review.
export const NAV = [
    { href: '/dashboard', icon: LayoutDashboard, label: 'overview' },
    { href: '/plan', icon: Calculator, label: 'calculator' },
    { href: '/ledger', icon: BookOpen, label: 'ledger' },
    { href: '/performance', icon: LineChart, label: 'performance' },
    { href: '/market', icon: CandlestickChart, label: 'market' },
    { href: '/watchlist', icon: Star, label: 'watchlist' },
] as const;

const Sidebar = ({ user }: { user: User }) => {
    const t = useTranslations('Sidebar');
    const pathname = usePathname();
    const router = useRouter();

    const handleSignOut = async () => {
        await signOut();
        router.push('/sign-in');
    };

    return (
        <aside className="sidebar">
            <Link href="/dashboard" className="px-2 pt-1 pb-2" aria-label={t('homeAria')}>
                <Image src="/assets/images/logo.png" alt="OpenStock" width={150} height={38} priority />
            </Link>

            {/* R20: five places and nothing else (R30: six, with the watch page). No list of symbols here: the watchlist page has it, and a column of
                tickers on every page is a market-terminal habit this app avoids. */}
            <nav className="flex flex-col gap-0.5">
                {NAV.map(({ href, icon: Icon, label }) => (
                    <Link key={href} href={href} className={cn('side-item', pathname === href && 'is-active')}>
                        <Icon /> {t(label)}
                    </Link>
                ))}
            </nav>

            <div className="mt-auto flex flex-col gap-0.5">
                <LanguageSwitcher />
            </div>

            <div className="flex items-center gap-2.5 border-t border-line pt-3 px-1">
                <Link href="/profile" className={cn('-m-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] p-1 transition-colors hover:bg-white/5', pathname === '/profile' && 'bg-white/5')}>
                    <span className="grid size-8 flex-none place-items-center rounded-full bg-brand-soft text-[13px] font-bold text-brand-ink">
                        {user.name?.[0]?.toUpperCase() ?? '?'}
                    </span>
                    <span className="min-w-0 flex-1">
                        <span dir="auto" className="block truncate text-[13px] font-semibold text-foreground">{user.name}</span>
                        <span dir="auto" className="block truncate text-[12px] text-faint">{user.email}</span>
                    </span>
                </Link>
                <button type="button" onClick={handleSignOut} className="icon-btn" title={t('signOut')} aria-label={t('signOut')}>
                    <LogOut />
                </button>
            </div>
        </aside>
    );
};

export default Sidebar;
