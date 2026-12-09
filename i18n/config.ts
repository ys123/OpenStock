// Languages the signed-in app and auth pages ship in. The marketing site stays English
// (and static); only routes that already render per request read the locale cookie.
// R23: Simplified Chinese and English only
export const LOCALES = ['zh', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
// Simplified Chinese is the default (R12): the person this instance runs for reads Chinese
export const DEFAULT_LOCALE: Locale = 'zh';
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export const LOCALE_NAMES: Record<Locale, string> = { zh: '简体中文', en: 'English' };

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

// Message keys for data titles that live in lib/ ("Consumer & health" -> "consumerHealth")
export const toMessageKey = (text: string) =>
    text.replace(/[^A-Za-z0-9]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toLowerCase());
