import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import type { Role } from '@/api';
import { go } from '@/app/navigation/nav';
import { ActionBar, Screen } from '@/components/layout/Screen';
import type { IconName } from '@/components/icons';
import { Button, InfoBox, RadioCard, Txt } from '@/components/ui';
import { useFeature } from '@/hooks/api';
import { colors } from '@/theme';

import { PageTitle, type ScreenProps } from '../auth/shared';
import { SignupHeader } from './parts';

const ROLES: { role: Role; icon: IconName; key: 'electrician' | 'dealer' | 'distributor' }[] = [
  { role: 'ELECTRICIAN', icon: 'zap', key: 'electrician' },
  { role: 'DEALER', icon: 'store', key: 'dealer' },
  { role: 'DISTRIBUTOR', icon: 'truck', key: 'distributor' },
];

/**
 * SignupRole, step 1 (build spec §9.2 #5). A role whose sign-up Pantan has paused
 * (signup_* flags, ADR-0012 §4) isn't offered; a note says which. All paused: no Continue.
 */
export function SignupRole({ navigation }: ScreenProps<'SignupRole'>) {
  const { t } = useTranslation('signup');
  const ta = useTranslation('approval').t;
  const open: Record<Role, boolean> = {
    ELECTRICIAN: useFeature('signup_electrician'),
    DEALER: useFeature('signup_dealer'),
    DISTRIBUTOR: useFeature('signup_distributor'),
  };
  const offered = ROLES.filter((r) => open[r.role]);
  const paused = ROLES.filter((r) => !open[r.role]);
  const [picked, setRole] = useState<Role>('ELECTRICIAN');
  const role = open[picked] ? picked : offered[0]?.role;

  return (
    <Screen
      header={<SignupHeader step={1} />}
      contentStyle={styles.content}
      footer={
        role ? (
          <ActionBar>
            <Button label={t('role.continue')} onPress={() => go('SignupDetails', { role })} />
          </ActionBar>
        ) : undefined
      }
    >
      <PageTitle title={t('role.title')} subtitle={t('role.subtitle')} />
      {offered.length ? (
        <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel={t('role.legend')}>
          {offered.map((r) => (
            <RadioCard
              key={r.role}
              icon={r.icon}
              title={t(`role.${r.key}`)}
              subtitle={t(`role.${r.key}Body`)}
              selected={role === r.role}
              onPress={() => setRole(r.role)}
            />
          ))}
        </View>
      ) : null}
      {paused.length ? (
        <InfoBox icon="pause" tone="amber">
          {offered.length
            ? ta('paused.signupRoles', { roles: paused.map((r) => t(`role.${r.key}`)).join(', ') })
            : ta('paused.signup')}
        </InfoBox>
      ) : null}
      <Txt s={15} c={colors.ink2} align="center">
        {t('role.haveAccount')}{' '}
        <Txt s={15} w={800} c={colors.red} accessibilityRole="link" onPress={() => navigation.popTo('Login')}>
          {t('role.login')}
        </Txt>
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, gap: 18 },
  list: { gap: 12 },
});
