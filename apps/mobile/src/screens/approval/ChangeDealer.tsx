import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { ApiError, isGuestSession } from '@/api';
import { goBack, goHome } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { DealerPickerField, useDealerPicker, useDealerRequestErrorText } from '@/components/domain/approval';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, InfoBox, Txt } from '@/components/ui';
import { ELECTRICIAN_REQUESTS_PER_DAY } from '@/config/app';
import { useChangeDealer, useMyDealerRequest, useRefreshSession } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors } from '@/theme';

/** Refusals that are about the dealer he chose, shown under the field. */
const DEALER_ERRORS = ['NOT_FOUND', 'NOT_ACTIVE', 'VALIDATION', 'LIMIT_REACHED', 'INVALID_STATE'];

/**
 * "Change Dealer" (ADR-0013 §2–3): a guest electrician sends his request to another dealer,
 * which cancels a pending one. At most 3 requests a day (sign-up included); the count left is
 * shown and LIMIT_REACHED gets a plain message. Back on Home the card shows the new dealer.
 */
export function ChangeDealer(_: NativeStackScreenProps<AppParamList, 'ChangeDealer'>) {
  const { t } = useTranslation('approval');
  const guest = useSession((s) => isGuestSession(s.session));
  const current = useMyDealerRequest();
  const picker = useDealerPicker();
  const errorText = useDealerRequestErrorText();
  const refreshSession = useRefreshSession();

  const change = useChangeDealer({
    onSuccess: (r) => {
      toast(t('changeDealer.sent', { dealer: r.dealer.name }));
      goBack();
    },
    onError: (e) => {
      const msg = errorText(e);
      if (e instanceof ApiError && e.code === 'INVALID_STATE' && e.meta?.state === 'ACTIVE') {
        // Approved meanwhile: unlock the app.
        toast(msg);
        void refreshSession().finally(() => goHome());
        return;
      }
      if (e instanceof ApiError && DEALER_ERRORS.includes(e.code)) picker.setServerError(msg);
      toast(msg);
    },
  });

  const r = current.data;
  const left = r?.requestsLeftToday ?? ELECTRICIAN_REQUESTS_PER_DAY;
  const found = picker.found;
  const sameAsPending = Boolean(found && r?.status === 'PENDING' && r.dealer.publicId === found.publicId);

  return (
    <Screen
      header={<TopBar title={t('changeDealer.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={found ? `${t('changeDealer.send')} · ${found.name}` : t('changeDealer.send')}
            icon="send"
            haptic
            loading={change.isPending}
            disabled={!guest || !found || left <= 0 || sameAsPending || Boolean(picker.message)}
            onPress={() => found && change.mutate(found.publicId)}
          />
        </ActionBar>
      }
    >
      <Txt s={16} lh={1.5} c={colors.ink2}>
        {t('changeDealer.intro')}
      </Txt>
      {r?.status === 'PENDING' ? (
        <InfoBox icon="clock" tone="amber">
          {t('changeDealer.current', { dealer: r.dealer.name })}
        </InfoBox>
      ) : null}
      <DealerPickerField picker={picker} />
      {sameAsPending ? (
        <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
          {t('changeDealer.alreadyWaiting')}
        </Txt>
      ) : null}
      {left <= 0 ? (
        <InfoBox icon="alert" tone="red">
          {t('guest.noRequestsLeft', { limit: ELECTRICIAN_REQUESTS_PER_DAY })}
        </InfoBox>
      ) : r ? (
        <Txt s={14} w={600} c={colors.ink2}>
          {t('changeDealer.left', { count: left, limit: ELECTRICIAN_REQUESTS_PER_DAY })}
        </Txt>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 16, paddingBottom: 24 },
});
