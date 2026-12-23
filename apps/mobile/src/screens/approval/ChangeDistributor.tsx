import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { ApiError, isGuestSession } from '@/api';
import { goBack, goHome } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { DistributorPickerField, useDistributorPicker, useDealerRequestErrorText } from '@/components/domain/approval';
import { TopBar } from '@/components/layout/Bars';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, InfoBox, Txt } from '@/components/ui';
import { DEALER_REQUESTS_PER_DAY } from '@/config/app';
import { useChangeDistributor, useMyDistributorRequest, useRefreshSession } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors } from '@/theme';

/** Refusals that are about the distributor he chose, shown under the field. */
const DISTRIBUTOR_ERRORS = ['NOT_FOUND', 'NOT_ACTIVE', 'VALIDATION', 'LIMIT_REACHED', 'INVALID_STATE'];

/**
 * "Change Distributor" (ADR-0014 §2, mirrors Change Dealer): a guest dealer sends his request to
 * another distributor, which cancels a pending one. At most 3 requests a day (sign-up included).
 */
export function ChangeDistributor(_: NativeStackScreenProps<AppParamList, 'ChangeDistributor'>) {
  const { t } = useTranslation('approval');
  const guest = useSession((s) => isGuestSession(s.session) && s.session?.role === 'DEALER');
  const current = useMyDistributorRequest();
  const picker = useDistributorPicker();
  const errorText = useDealerRequestErrorText('distributor');
  const refreshSession = useRefreshSession();

  const change = useChangeDistributor({
    onSuccess: (r) => {
      toast(t('changeDistributor.sent', { name: r.distributor.name }));
      goBack();
    },
    onError: (e) => {
      const msg = errorText(e);
      if (e instanceof ApiError && e.code === 'INVALID_STATE' && e.meta?.state === 'ACTIVE') {
        toast(msg);
        void refreshSession().finally(() => goHome());
        return;
      }
      if (e instanceof ApiError && DISTRIBUTOR_ERRORS.includes(e.code)) picker.setServerError(msg);
      toast(msg);
    },
  });

  const r = current.data;
  const left = r?.requestsLeftToday ?? DEALER_REQUESTS_PER_DAY;
  const found = picker.found;
  const sameAsPending = Boolean(found && r?.status === 'PENDING' && r.distributor.publicId === found.publicId);

  return (
    <Screen
      header={<TopBar title={t('changeDistributor.title')} />}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button
            label={found ? `${t('changeDistributor.send')} · ${found.name}` : t('changeDistributor.send')}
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
        {t('changeDistributor.intro')}
      </Txt>
      {r?.status === 'PENDING' ? (
        <InfoBox icon="clock" tone="amber">
          {t('changeDistributor.current', { name: r.distributor.name })}
        </InfoBox>
      ) : null}
      <DistributorPickerField picker={picker} />
      {sameAsPending ? (
        <Txt s={13} w={600} c={colors.red} accessibilityLiveRegion="polite">
          {t('changeDistributor.alreadyWaiting')}
        </Txt>
      ) : null}
      {left <= 0 ? (
        <InfoBox icon="alert" tone="red">
          {t('guestDealer.noRequestsLeft', { limit: DEALER_REQUESTS_PER_DAY })}
        </InfoBox>
      ) : r ? (
        <Txt s={14} w={600} c={colors.ink2}>
          {t('changeDealer.left', { count: left, limit: DEALER_REQUESTS_PER_DAY })}
        </Txt>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, gap: 16, paddingBottom: 24 },
});
