import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { isGuestSession } from '@/api';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Hero, Row, Rows, Txt } from '@/components/ui';
import { useSession } from '@/store/session';
import { colors } from '@/theme';

import { type ScreenProps, useSuccessBack } from '../auth/shared';

/**
 * SignupReview (build spec §9.2 #11): the dealer account is active, no approval. Not signed in
 * on arrival; Show My QR signs in and opens DealerQR, Go to Home and hardware Back sign in to
 * DealerHome. With dealer_distributor_approval on (ADR-0014 §2) the account waits for Pantan's
 * approval instead (ADR-0025): amber "Request sent", no Show My QR (his QR works only once
 * approved). The distributor he chose is still shown: he'll redeem with them.
 */
export function SignupReview({ route }: ScreenProps<'SignupReview'>) {
  const { session, username, distributorName, distributorId } = route.params;
  const { t } = useTranslation('signup');
  const pending = isGuestSession(session);
  const goHome = useCallback(() => useSession.getState().signIn(session), [session]);
  useSuccessBack(goHome);

  return (
    <Screen
      header={<View style={styles.top} />}
      topColor={colors.bg}
      footer={
        <ActionBar>
          {pending ? null : (
            <Button
              label={t('review.showQr')}
              icon="scan"
              onPress={() => useSession.getState().signIn(session, { screen: 'DealerQR' })}
            />
          )}
          <Button label={t('review.goHome')} variant={pending ? 'primary' : 'secondary'} onPress={goHome} />
        </ActionBar>
      }
      contentStyle={styles.content}
    >
      <Hero
        tone={pending ? 'amber' : 'green'}
        icon={pending ? 'clock' : 'check'}
        title={pending ? t('review.pendingTitle') : t('review.title')}
      >
        <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.sub}>
          {pending ? t('review.pendingSubtitle', { name: distributorName }) : t('review.subtitle')}
        </Txt>
      </Hero>
      <Rows>
        <Row icon="idCard" label={t('review.dealerCode')} value={session.publicId} />
        <Row icon="user" label={t('review.username')} value={username} />
        <Row icon="truck" label={t('review.distributor')} value={distributorName} />
        <Row icon="document" label={t('review.distributorId')} value={distributorId} last />
      </Rows>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { height: 12 },
  content: { paddingTop: 8 },
  sub: { maxWidth: 300 },
});
