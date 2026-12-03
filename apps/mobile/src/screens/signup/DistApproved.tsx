import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api';
import { DistributorIdCard, DistributorIdCardSkeleton } from '@/components/domain/home/DistributorIdCard';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, ErrorCard, Hero, InfoBox, QueryView, Txt } from '@/components/ui';
import { useApiMutation, useApplicationStatus } from '@/hooks/api';
import { useSession } from '@/store/session';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { buildQr } from '@/utils/qr';

import { apiCode, type ScreenProps, useSuccessBack } from '../auth/shared';

/**
 * DistApproved (build spec §9.2 #14): the admin approved the application and issued the
 * Distributor ID. The card comes from the application status. Go to Home (and hardware Back)
 * activates the account and signs in, which resets to DistHome.
 */
export function DistApproved({ route }: ScreenProps<'DistApproved'>) {
  const { applicationId } = route.params;
  const { t } = useTranslation('signup');
  const status = useApplicationStatus(applicationId);

  const activate = useApiMutation(() => api.activateApprovedDistributor(applicationId), {
    onSuccess: (session) => useSession.getState().signIn(session),
    onError: (e) => toast(apiCode(e) === 'NETWORK' ? t('common:errors.network') : t('common:errors.generic')),
  });
  const { mutate, isPending } = activate;
  const goHome = useCallback(() => {
    if (!isPending) mutate();
  }, [isPending, mutate]);
  useSuccessBack(goHome);

  return (
    <Screen
      header={<View style={styles.top} />}
      topColor={colors.bg}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('approved.goHome')} onPress={goHome} loading={isPending} haptic />
        </ActionBar>
      }
    >
      <Hero tone="green" icon="check" title={t('approved.title')}>
        <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.sub}>
          {t('approved.subtitle')}
        </Txt>
      </Hero>
      <QueryView q={status} skeleton={<DistributorIdCardSkeleton showActions />}>
        {(s) =>
          s.distributorId && s.issuedAt ? (
            <DistributorIdCard
              showActions
              card={{
                name: s.companyName,
                ownerName: s.ownerName,
                serviceAreas: s.serviceAreas,
                distributorId: s.distributorId,
                issuedAt: s.issuedAt,
                qrPayload: buildQr('DISTRIBUTOR', s.distributorId),
              }}
            />
          ) : (
            <ErrorCard onRetry={() => void status.refetch()} />
          )
        }
      </QueryView>
      <InfoBox>{t('approved.info')}</InfoBox>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { height: 12 },
  content: { paddingTop: 8 },
  sub: { maxWidth: 300 },
});
