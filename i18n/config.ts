// Languages the signed-in app and auth pages ship in. The marketing site stays English
// (and static); only routes that already render per request read the locale cookie.
export const LOCALES = ['zh', 'en', 'pl', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];
// Simplified Chinese is the default (R12): the person this instance runs for reads Chinese
export const DEFAULT_LOCALE: Locale = 'zh';
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export const LOCALE_NAMES: Record<Locale, string> = { zh: '简体中文', en: 'English', pl: 'Polski', ar: 'العربية' };

// Arabic reads right to left; the rest of the app is written with logical (start/end) spacing, so this is the only switch.
export const localeDir = (locale: string): 'rtl' | 'ltr' => (locale === 'ar' ? 'rtl' : 'ltr');

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

// Message keys for data titles that live in lib/ ("Consumer & health" -> "consumerHealth")
export const toMessageKey = (text: string) =>
    text.replace(/[^A-Za-z0-9]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toLowerCase());
