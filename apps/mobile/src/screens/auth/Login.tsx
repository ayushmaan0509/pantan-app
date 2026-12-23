import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, ApiError, type Role } from '@/api';
import { go } from '@/app/navigation/nav';
import { Icon, type IconName } from '@/components/icons';
import { Screen } from '@/components/layout/Screen';
import { Button, Field, InfoBox, PasswordField, Txt } from '@/components/ui';
import { DEMO_MODE, DEMO_PASSWORD } from '@/config/app';
import { useApiMutation } from '@/hooks/api';
import { useSession } from '@/store/session';
import { colors } from '@/theme';

import { LogoTile, PageTitle, type ScreenProps } from './shared';

/** Demo-mode pre-fill per role (build spec §9.1 #3, §11.4). */
const DEMO_IDS: Record<Role, string> = {
  ELECTRICIAN: 'nabil',
  DEALER: 'abc.electricals',
  DISTRIBUTOR: 'pqr.distributors',
};
const DEMO_ID_SET = new Set(Object.values(DEMO_IDS));

/** The "Login as" tiles: the picked role is unmistakable (red border, tint, tick). */
const ROLE_TILES: { role: Role; icon: IconName; label: string }[] = [
  { role: 'ELECTRICIAN', icon: 'zap', label: 'login.roleElectrician' },
  { role: 'DEALER', icon: 'store', label: 'login.roleDealer' },
  { role: 'DISTRIBUTOR', icon: 'truck', label: 'login.roleDistributor' },
];

function RoleTile({ icon, label, on, onPress }: { icon: IconName; label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      style={[styles.tile, on && styles.tileOn]}
    >
      <View style={[styles.tileIcon, on && styles.tileIconOn]}>
        <Icon name={icon} size={20} color={on ? colors.white : colors.ink2} />
      </View>
      <Txt s={13} w={on ? 800 : 600} c={on ? colors.red : colors.ink2} numberOfLines={1}>
        {label}
      </Txt>
      {on ? (
        <View style={styles.tick}>
          <Icon name="check" size={11} color={colors.white} />
        </View>
      ) : null}
    </Pressable>
  );
}

const MISMATCH_KEY: Record<Role, string> = {
  ELECTRICIAN: 'login.roleMismatchElectrician',
  DEALER: 'login.roleMismatchDealer',
  DISTRIBUTOR: 'login.roleMismatchDistributor',
};

/**
 * Login (build spec §9.1 #3). Password only. The role comes ONLY from the segmented control
 * (§7 bug note): it decides which app opens, never the previously logged-in role. Signing in
 * swaps the navigator tree, so Back can't return to auth.
 */
export function Login({ route, navigation }: ScreenProps<'Login'>) {
  const { t } = useTranslation('auth');
  const [role, setRole] = useState<Role>(route.params?.role ?? 'ELECTRICIAN');
  const [identifier, setIdentifier] = useState(DEMO_MODE ? DEMO_IDS[role] : '');
  const [password, setPassword] = useState(DEMO_MODE ? DEMO_PASSWORD : '');
  const [error, setError] = useState<string | null>(null);
  // Why he was signed out (paused / closed by Pantan, ADR-0014 §3). Shown until he signs in again.
  const notice = useSession((s) => s.signOutNotice);

  const login = useApiMutation(
    (v: { role: Role; identifier: string; password: string }) => api.login(v),
    {
      onSuccess: (session) => useSession.getState().signIn(session),
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'PENDING_APPROVAL') {
          go('SignupReviewDistributor', { applicationId: String(e.meta?.applicationId ?? '') });
          return;
        }
        if (e instanceof ApiError && e.code === 'ROLE_MISMATCH') {
          const actual = e.meta?.actualRole as Role | undefined;
          setError(actual ? t(MISMATCH_KEY[actual]) : t('login.invalidCredentials'));
          return;
        }
        if (e instanceof ApiError && e.code === 'INVALID_CREDENTIALS') {
          setError(t('login.invalidCredentials'));
          return;
        }
        if (e instanceof ApiError) {
          // Other codes (e.g. NOT_ACTIVE) carry user-facing copy; show it rather than a blanket error.
          setError(e.code === 'NETWORK' ? t('common:errors.network') : e.message);
          return;
        }
        console.error('[Login] unexpected error', e);
        setError(t('common:errors.generic'));
      },
    },
  );

  const pickRole = (r: Role) => {
    setRole(r);
    setError(null);
    // Switching role updates the demo pre-fill, unless the user typed their own identifier.
    if (DEMO_MODE && (identifier === '' || DEMO_ID_SET.has(identifier))) {
      setIdentifier(DEMO_IDS[r]);
      if (!password) setPassword(DEMO_PASSWORD);
    }
  };

  const canSubmit = identifier.trim().length > 0 && password.length > 0;
  const submit = () => {
    setError(null);
    login.mutate({ role, identifier: identifier.trim(), password });
  };

  return (
    <Screen
      header={
        <View style={styles.header}>
          <Pressable
            onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('Welcome'))}
            style={styles.back}
            accessibilityRole="button"
            accessibilityLabel={t('common:actions.back')}
          >
            <Icon name="arrowLeft" size={26} color={colors.white} />
          </Pressable>
          <View style={styles.brand}>
            <LogoTile size={32} symbol={19} radius={8} />
            <Txt s={16} w={800} c={colors.white}>
              {t('appName')}
            </Txt>
          </View>
        </View>
      }
      contentStyle={styles.content}
    >
      <PageTitle title={t('login.title')} subtitle={t('login.subtitle')} />
      {notice ? (
        <InfoBox tone="red" icon="alert">
          {notice}
        </InfoBox>
      ) : null}
      <View style={styles.roleBlock}>
        <Txt s={13} w={700} c={colors.ink2}>
          {t('login.loginAs')}
        </Txt>
        <View style={styles.roles} accessibilityRole="radiogroup" accessibilityLabel={t('login.loginAs')}>
          {ROLE_TILES.map((r) => (
            <RoleTile key={r.role} icon={r.icon} label={t(r.label)} on={role === r.role} onPress={() => pickRole(r.role)} />
          ))}
        </View>
      </View>
      <Field
        label={t('login.identifier')}
        icon="user"
        value={identifier}
        onChangeText={(v) => {
          setIdentifier(v);
          setError(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
      />
      <PasswordField
        label={t('login.password')}
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => canSubmit && submit()}
        error={error}
      />
      <Pressable
        onPress={() => go('ForgotPassword')}
        style={styles.forgot}
        accessibilityRole="link"
      >
        <Txt s={15} w={700} c={colors.red}>
          {t('login.forgot')}
        </Txt>
      </Pressable>
      <Button
        label={t('login.submitAs', { role: t(ROLE_TILES.find((r) => r.role === role)!.label) })}
        onPress={submit}
        loading={login.isPending}
        disabled={!canSubmit}
      />
      <View style={styles.divider}>
        <View style={styles.line} />
        <Txt s={14} c={colors.ink2}>
          {t('login.newTo')}
        </Txt>
        <View style={styles.line} />
      </View>
      <Button label={t('login.createAccount')} variant="secondary" onPress={() => go('SignupRole')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
    paddingRight: 20,
    backgroundColor: colors.red,
  },
  back: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  content: { paddingTop: 8, gap: 18 },
  forgot: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', marginTop: -8 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  line: { flex: 1, height: 1, backgroundColor: colors.line },
  roleBlock: { gap: 8 },
  roles: { flexDirection: 'row', gap: 10 },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  tileOn: { borderWidth: 2, borderColor: colors.red, backgroundColor: colors.redTint },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F0EC',
  },
  tileIconOn: { backgroundColor: colors.red },
  tick: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.red,
  },
});
