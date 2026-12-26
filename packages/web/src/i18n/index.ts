import { createI18n } from 'vue-i18n';
import { en } from './en.ts';

export const messages = createI18n({ legacy: false, locale: 'en', messages: { en } });
