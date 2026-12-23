import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { api } from '@/api';
import { go } from '@/app/navigation/nav';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Hero, QueryView, Row, Rows, Skeleton, Timeline } from '@/components/ui';
import { REVIEW_TIME_TEXT, SUPPORT_PHONE } from '@/config/app';
import { useApiMutation, useApplicationStatus, useContent } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { formatMobile } from '@/utils/format';
import { supportView } from '@/utils/simpleText';

import { apiCode, type ScreenProps, useSuccessBack } from '../auth/shared';

/**
 * SignupReviewDistributor (build spec §9.2 #13): the distributor application is waiting for
 * the Pantan admin. Reached right after sign-up (with the mobile) or from Login when a pending
 * distributor tries to log in. Back (button or hardware) goes to Login, never into the form.
 */
export function SignupReviewDistributor({ route, navigation }: ScreenProps<'SignupReviewDistributor'>) {
  const { applicationId, mobile } = route.params;
  const { t } = useTranslation('signup');
  const status = useApplicationStatus(applicationId);
  // ADR-0019: the support number the admin set, or the bundled one.
  const supportPhone = supportView(useContent('support').data).phone ?? SUPPORT_PHONE;

  const backToLogin = useCallback(
    () =>
      navigation.reset({
        index: 1,
        routes: [{ name: 'Welcome' }, { name: 'Login', params: { role: 'DISTRIBUTOR' } }],
      }),
    [navigation],
  );
  useSuccessBack(backToLogin);

  const check = useApiMutation(() => api.getApplicationStatus(applicationId), {
    onSuccess: (s) => {
      if (s.status === 'APPROVED') go('DistApproved', { applicationId });
      else if (s.status === 'REJECTED') toast(t('waiting.rejected', { phone: supportPhone }));
      else toast(t('waiting.stillReview'));
    },
    onError: (e) => toast(apiCode(e) === 'NETWORK' ? t('common:errors.network') : t('common:errors.generic')),
  });

  return (
    <Screen
      header={<View style={styles.top} />}
      topColor={colors.bg}
      contentStyle={styles.content}
      footer={
        <ActionBar>
          <Button label={t('waiting.checkStatus')} onPress={() => check.mutate()} loading={check.isPending} />
          <Button label={t('waiting.backToLogin')} variant="secondary" onPress={backToLogin} />
        </ActionBar>
      }
    >
      <Hero tone="amber" icon="clock" title={t('waiting.title')} subtitle={t('waiting.subtitle')} />
      <QueryView
        q={status}
        skeleton={
          <>
            <Skeleton height={300} radius={20} />
            <Skeleton height={160} radius={20} />
          </>
        }
      >
        {(s) => (
          <>
            <Timeline
              steps={[
                {
                  state: 'done',
                  title: t('waiting.accountCreated'),
                  subtitle: t('waiting.accountCreatedSub', { company: s.companyName }),
                },
                {
                  state: 'done',
                  title: t('waiting.mobileVerified'),
                  subtitle: mobile ? formatMobile(mobile) : undefined,
                },
                {
                  state: 'now',
                  title: t('waiting.approval'),
                  subtitle: t('waiting.approvalSub', { time: REVIEW_TIME_TEXT }),
                },
                { state: 'todo', title: t('waiting.idIssued'), subtitle: t('waiting.idIssuedSub') },
              ]}
            />
            <Rows>
              <Row label={t('waiting.applicationId')} value={s.applicationId} />
              <Row label={t('waiting.role')} value={t('waiting.roleDistributor')} />
              <Row label={t('waiting.serviceArea')} value={s.serviceAreas.join(', ')} last />
            </Rows>
          </>
        )}
      </QueryView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { height: 12 },
  content: { paddingTop: 8 },
});
