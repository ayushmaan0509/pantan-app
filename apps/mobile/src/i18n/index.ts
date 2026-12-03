import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import type { Lang } from '@/api';

import { resources } from './resources';

/**
 * i18next with one namespace per feature area (build spec §3.1: English, বাংলা, हिन्दी).
 * English is the source; bn/hi fall back to it key by key while translations are missing.
 *
 * Usage in a screen: `const { t } = useTranslation('redeem'); t('rewards.title')`.
 * Amounts and names are interpolated, never concatenated: t('redeem.request', { amount }).
 */
export const NAMESPACES = [
  'common',
  'auth',
  'signup',
  'home',
  'redeem',
  'receiver',
  'content',
  'profile',
  'demo',
  // ADR-0013: dealer approval, guest mode, box scanning
  'approval',
  // ADR-0012: picture banners, uploaded PDFs, feature flags
  'custom',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  ns: NAMESPACES as unknown as string[],
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function setLanguage(lang: Lang) {
  void i18n.changeLanguage(lang);
}

export default i18n;
