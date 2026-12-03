import { createTranslator, type Messages } from 'next-intl';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/i18n/config';

// Emails go out from auth callbacks, often with no user request to read a cookie from,
// so the caller passes the locale and the messages are loaded directly instead of through getTranslations.
export const getEmailTranslator = async (locale: unknown = DEFAULT_LOCALE) => {
    const lang: Locale = isLocale(locale) ? locale : DEFAULT_LOCALE;
    const messages = (await import(`../../messages/${lang}.json`)).default as Messages;
    return { lang, t: createTranslator({ locale: lang, messages, namespace: 'Emails' }) };
};
