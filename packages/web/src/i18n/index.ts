import { createI18n } from 'vue-i18n';
import { en } from './en.ts';
import { fr } from './fr.ts';

export function localeOf(languages: readonly string[]): 'en' | 'fr' {
    return /^fr\b/i.test(languages[0] ?? '') ? 'fr' : 'en';
}

export function createMessages(locale: 'en' | 'fr') {
    return createI18n({ legacy: false, locale, messages: { en, fr } });
}
