import { useTranslation } from 'react-i18next';

import { ApiError } from '@/api';
import { ELECTRICIAN_REQUESTS_PER_DAY } from '@/config/app';

/** FEATURE_OFF: the server paused this feature (ADR-0012 §4). */
export const isFeatureOff = (e: unknown) => e instanceof ApiError && e.code === 'FEATURE_OFF';

/** The guest lock: an electrician still waiting for his dealer (ADR-0013 §3). */
export const isGuestLock = (e: unknown) =>
  e instanceof ApiError && e.code === 'NOT_ACTIVE' && e.meta?.reason === 'AWAITING_DEALER_APPROVAL';

/**
 * Plain-English copy for the dealer-request errors: the dealer lookup, electrician sign-up's
 * dealer and "Change dealer" (CONTRACT-0012-0013 lookup_dealer, register_electrician,
 * change_dealer). Anything it doesn't know shows the server's own message.
 */
export function useDealerRequestErrorText() {
  const { t } = useTranslation('approval');
  const tc = useTranslation('common').t;
  return (e: unknown): string => {
    if (!(e instanceof ApiError)) return tc('errors.generic');
    const m = e.meta ?? {};
    switch (e.code) {
      case 'NETWORK':
        return tc('errors.network');
      case 'RATE_LIMITED':
        return t('errors.rateLimited');
      case 'FEATURE_OFF':
        return t('paused.body');
      case 'NOT_FOUND':
        return t('dealerPicker.notFound');
      case 'NOT_ACTIVE':
        return t('dealerPicker.notActive');
      case 'VALIDATION':
        return m.field === 'dealerId' ? t('dealerPicker.badFormat') : e.message || tc('errors.generic');
      case 'LIMIT_REACHED':
        return m.reason === 'DEALER_PENDING'
          ? t('dealerPicker.dealerBusy')
          : t('dealerPicker.tooManyToday', { limit: Number(m.limit ?? ELECTRICIAN_REQUESTS_PER_DAY) });
      case 'INVALID_STATE':
        return m.state === 'ACTIVE' ? t('changeDealer.alreadyActive') : t('changeDealer.alreadyWaiting');
      default:
        return e.message || tc('errors.generic');
    }
  };
}
