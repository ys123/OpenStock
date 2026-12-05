import { cookies } from 'next/headers';
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, type Locale } from '@/i18n/config';

// Saved choice first, then Simplified Chinese (R12: the default, whatever the browser asks for). Other languages are
// one pick away in the language menu, which saves the cookie.
export async function resolveLocale(): Promise<Locale> {
    const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(saved)) return saved;
    return DEFAULT_LOCALE;
}
