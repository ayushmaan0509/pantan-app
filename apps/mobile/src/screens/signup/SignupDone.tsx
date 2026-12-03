import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { isGuestSession } from '@/api';
import { Icon } from '@/components/icons';
import { ActionBar, Screen } from '@/components/layout/Screen';
import { Button, Hero, Row, Rows, Txt } from '@/components/ui';
import { useSession } from '@/store/session';
import { colors } from '@/theme';
import { firstName } from '@/utils/format';

import { type ScreenProps, useSuccessBack } from '../auth/shared';

/**
 * SignupDone (build spec §9.2 #9): the new electrician's account. Not signed in on arrival;
 * each exit signs in (which swaps to the electrician app): Start Scanning lands on Scan, Go to
 * Home and hardware Back land on Main.
 *
 * ADR-0013: while his dealer hasn't approved him he signs in as a guest, so this says the
 * request was sent to that dealer and offers only Go to Home (scanning is locked until then).
 */
export function SignupDone({ route }: ScreenProps<'SignupDone'>) {
  const { session, username, dealerName } = route.params;
  const { t } = useTranslation('signup');
  const ta = useTranslation('approval').t;
  const guest = isGuestSession(session);
  const goHome = useCallback(() => useSession.getState().signIn(session), [session]);
  useSuccessBack(goHome);

  return (
    <Screen
      header={<View style={styles.top} />}
      topColor={colors.bg}
      footer={
        <ActionBar>
          {guest ? (
            <Button label={t('done.goHome')} haptic onPress={goHome} />
          ) : (
            <>
              <Button
                label={t('done.startScanning')}
                icon="scan"
                haptic
                onPress={() => useSession.getState().signIn(session, { screen: 'Scan' })}
              />
              <Button label={t('done.goHome')} variant="secondary" onPress={goHome} />
            </>
          )}
        </ActionBar>
      }
      contentStyle={styles.content}
    >
      {guest ? (
        <Hero tone="amber" icon="clock" title={ta('signup.doneTitle', { name: firstName(session.displayName) })}>
          <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.sub}>
            {ta('signup.doneBody', { dealer: dealerName ?? ta('signup.yourDealer') })}
          </Txt>
        </Hero>
      ) : (
        <Hero tone="green" icon="check" title={t('done.title', { name: firstName(session.displayName) })}>
          <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.sub}>
            {t('done.subtitle')}
          </Txt>
        </Hero>
      )}
      <Rows>
        <Row icon="idCard" label={t('done.electricianId')} value={session.publicId} />
        {guest && dealerName ? <Row icon="store" label={ta('signup.doneDealer')} value={dealerName} /> : null}
        <Row icon="user" label={t('done.username')} value={username} last />
      </Rows>
      <View style={styles.note}>
        <Icon name={guest ? 'clock' : 'star'} size={22} color={colors.amberStar} strokeWidth={2} />
        <Txt s={15} w={700} lh={1.4} c={colors.amberText} style={styles.flex}>
          {guest ? ta('signup.doneNote') : t('done.note')}
        </Txt>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { height: 12 },
  content: { paddingTop: 8 },
  sub: { maxWidth: 300 },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: colors.amberTint,
  },
  flex: { flex: 1 },
});
