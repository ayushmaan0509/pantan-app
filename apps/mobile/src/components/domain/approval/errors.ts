import { useTranslation } from 'react-i18next';

import { ApiError } from '@/api';
import { DEALER_REQUESTS_PER_DAY, ELECTRICIAN_REQUESTS_PER_DAY } from '@/config/app';

/** FEATURE_OFF: the server paused this feature (ADR-0012 §4). */
export const isFeatureOff = (e: unknown) => e instanceof ApiError && e.code === 'FEATURE_OFF';

/** The guest lock: an electrician waiting for his dealer, or a dealer for his distributor (ADR-0013/0014). */
export const isGuestLock = (e: unknown) =>
  e instanceof ApiError &&
  e.code === 'NOT_ACTIVE' &&
  (e.meta?.reason === 'AWAITING_DEALER_APPROVAL' || e.meta?.reason === 'AWAITING_DISTRIBUTOR_APPROVAL');

/**
 * Plain-English copy for the dealer-request errors: the dealer lookup, electrician sign-up's
 * dealer and "Change dealer" (CONTRACT-0012-0013 lookup_dealer, register_electrician,
 * change_dealer), or with `of: 'distributor'` "Change distributor" (CONTRACT-0014). NOT_ACTIVE
 * shows the server's words (pending, paused or closed). Anything else unknown shows its message.
 */
export function useDealerRequestErrorText(of: 'dealer' | 'distributor' = 'dealer') {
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
        return of === 'dealer' ? t('dealerPicker.notFound') : t('distributorPicker.notFound');
      case 'NOT_ACTIVE':
        return e.message || t('dealerPicker.notActive');
      case 'VALIDATION':
        return m.field === 'dealerId'
          ? t('dealerPicker.badFormat')
          : m.field === 'distributorId'
            ? t('distributorPicker.badFormat')
            : e.message || tc('errors.generic');
      case 'LIMIT_REACHED':
        if (of === 'distributor')
          return m.reason === 'DISTRIBUTOR_PENDING'
            ? t('distributorPicker.busy')
            : t('distributorPicker.tooManyToday', { limit: Number(m.limit ?? DEALER_REQUESTS_PER_DAY) });
        return m.reason === 'DEALER_PENDING'
          ? t('dealerPicker.dealerBusy')
          : t('dealerPicker.tooManyToday', { limit: Number(m.limit ?? ELECTRICIAN_REQUESTS_PER_DAY) });
      case 'INVALID_STATE':
        return m.state === 'ACTIVE'
          ? t('changeDealer.alreadyActive')
          : of === 'dealer'
            ? t('changeDealer.alreadyWaiting')
            : t('changeDistributor.alreadyWaiting');
      default:
        return e.message || tc('errors.generic');
    }
  };
}
