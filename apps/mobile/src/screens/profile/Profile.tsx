import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, Switch, View } from 'react-native';

import type { UserProfile } from '@/api';
import { go, roleRoute } from '@/app/navigation/nav';
import { Icon, type IconName } from '@/components/icons';
import { AppBar, TabTitle } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { ErrorCard, Row, Rows, Skeleton, Txt } from '@/components/ui';
import { APP_VERSION, DEMO_MODE } from '@/config/app';
import { useMe } from '@/hooks/api';
import { useLogout } from '@/hooks/useLogout';
import { usePrefs } from '@/store/prefs';
import { useUi } from '@/store/ui';
import { colors } from '@/theme';
import { formatMobile, initials, maskedMobile } from '@/utils/format';

/** Header name: business name for dealers and distributors, the person's name for electricians. */
export const profileDisplayName = (me: UserProfile) => me.businessName ?? me.name;

type InfoRow = { icon: IconName; label: string; value: string };

function useInfoRows(me: UserProfile): InfoRow[] {
  const { t } = useTranslation('profile');
  const mobile = { icon: 'phone' as const, label: t('profile.mobile') };
  switch (me.role) {
    case 'DEALER':
      return [
        { icon: 'user', label: t('profile.owner'), value: me.name },
        { ...mobile, value: formatMobile(me.mobile) },
        { icon: 'idCard', label: t('profile.dealerCode'), value: me.publicId },
        ...(me.linkedDistributor
          ? [
              {
                icon: 'truck' as const,
                label: t('profile.distributor'),
                value: t('profile.distributorValue', {
                  name: me.linkedDistributor.name,
                  id: me.linkedDistributor.publicId,
                }),
              },
            ]
          : []),
        { icon: 'mapPin', label: t('profile.location'), value: me.locality ?? me.city },
      ];
    case 'DISTRIBUTOR':
      return [
        { icon: 'user', label: t('profile.contact'), value: me.name },
        { ...mobile, value: formatMobile(me.mobile) },
        { icon: 'idCard', label: t('profile.distributorId'), value: me.publicId },
        { icon: 'mapPin', label: t('profile.serviceArea'), value: (me.serviceAreas ?? [me.city]).join(', ') },
        ...(me.bankLast4
          ? [{ icon: 'card' as const, label: t('profile.bankAccount'), value: t('profile.bankValue', { last4: me.bankLast4 }) }]
          : []),
      ];
    default:
      return [
        { ...mobile, value: maskedMobile() },
        { icon: 'idCard', label: t('profile.electricianId'), value: me.publicId },
        { icon: 'mapPin', label: t('profile.location'), value: me.city },
      ];
  }
}

/** Five taps within ~2 s on the version footer opens the Demo Panel (build spec §12). */
function useFiveTaps(onUnlock: () => void) {
  const taps = useRef<number[]>([]);
  return () => {
    const ts = Date.now();
    taps.current = [...taps.current.filter((x) => ts - x < 2000), ts];
    if (taps.current.length >= 5) {
      taps.current = [];
      onUnlock();
    }
  };
}

function Header({ me }: { me: UserProfile }) {
  const { t } = useTranslation('profile');
  const name = profileDisplayName(me);
  return (
    <View style={styles.headerCard}>
      <View style={styles.avatar}>
        {me.photoUri ? (
          <Image source={{ uri: me.photoUri }} style={styles.avatarImg} accessibilityIgnoresInvertColors />
        ) : (
          <Txt s={24} w={800} c={colors.red}>
            {initials(name)}
          </Txt>
        )}
      </View>
      <View style={styles.headerText}>
        <Txt s={20} w={800} lh={1.15} numberOfLines={1}>
          {name}
        </Txt>
        <View style={styles.verified}>
          <Icon name="shieldCheck" size={14} color={colors.greenText} strokeWidth={2.4} />
          <Txt s={12.5} w={700} c={colors.greenText} numberOfLines={1}>
            {t(`profile.verified.${me.role}`)}
          </Txt>
        </View>
      </View>
      <Pressable
        onPress={() => go('EditProfile')}
        accessibilityRole="button"
        accessibilityLabel={t('profile.editLabel')}
        style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}
      >
        <Icon name="edit" size={20} color={colors.ink} />
      </Pressable>
    </View>
  );
}

function Info({ me }: { me: UserProfile }) {
  const rows = useInfoRows(me);
  return (
    <Rows style={styles.info}>
      {rows.map((r, i) => (
        <Row key={r.label} icon={r.icon} label={r.label} value={r.value} last={i === rows.length - 1} />
      ))}
    </Rows>
  );
}

function OptionRow({
  icon,
  label,
  value,
  onPress,
  danger,
  last,
}: {
  icon: IconName;
  label: string;
  value?: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  const fg = danger ? colors.redDark : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.option, !last && styles.divider, pressed && styles.pressed]}
    >
      <Icon name={icon} size={24} color={fg} />
      <Txt s={16} w={700} c={fg} style={styles.optionLabel}>
        {label}
      </Txt>
      {value ? (
        <Txt s={15} c={colors.ink2}>
          {value}
        </Txt>
      ) : null}
      {danger ? null : <Icon name="chevronRight" size={20} color={colors.ink2} />}
    </Pressable>
  );
}

/** "Sounds & vibration": the feedback switch (src/services/feedback.ts), on by default. */
function FeedbackRow() {
  const { t } = useTranslation('profile');
  const on = usePrefs((s) => s.feedback);
  const setOn = usePrefs((s) => s.setFeedback);
  return (
    <View style={[styles.option, styles.divider]}>
      <Icon name="bell" size={24} color={colors.ink} />
      <View style={styles.optionLabel}>
        <Txt s={16} w={700}>
          {t('profile.feedback')}
        </Txt>
        <Txt s={13} c={colors.ink2}>
          {t('profile.feedbackHint')}
        </Txt>
      </View>
      <Switch
        value={on}
        onValueChange={setOn}
        accessibilityLabel={t('profile.feedback')}
        trackColor={{ false: colors.line, true: colors.green }}
        thumbColor={colors.white}
      />
    </View>
  );
}

/**
 * Profile tab root for every role (build spec §9.6 #63, §9.4 #42, §9.5 #52): registered as
 * Profile, DealerProfile and DistProfile. Rows come from the logged-in user's profile.
 */
export function ProfileScreen() {
  const { t } = useTranslation('profile');
  const me = useMe();
  const language = usePrefs((s) => s.language);
  const logout = useLogout();
  const tap = useFiveTaps(() => {
    if (DEMO_MODE) useUi.getState().openDemo();
  });

  return (
    <Screen
      inTabs
      header={
        <>
          <AppBar />
          <TabTitle title={t('profile.title')} />
        </>
      }
      contentStyle={styles.content}
      refreshing={me.isRefetching}
      onRefresh={() => void me.refetch()}
    >
      {me.isPending ? (
        <>
          <View style={styles.headerCard}>
            <Skeleton width={60} height={60} radius={30} />
            <View style={styles.headerText}>
              <Skeleton width="60%" height={20} radius={6} />
              <Skeleton width={150} height={22} radius={11} />
            </View>
          </View>
          <Skeleton height={154} radius={20} />
        </>
      ) : me.isError ? (
        <ErrorCard error={me.error} onRetry={() => void me.refetch()} />
      ) : (
        <>
          <Header me={me.data} />
          <Info me={me.data} />
        </>
      )}

      <View style={styles.options}>
        <OptionRow icon="edit" label={t('profile.editProfile')} onPress={() => go('EditProfile')} />
        <OptionRow
          icon="history"
          label={t('profile.rewardHistory')}
          onPress={() => go(roleRoute('history') as 'History')}
        />
        <OptionRow
          icon="globe"
          label={t('profile.language')}
          value={t(`common:languageNames.${language}`)}
          onPress={() => go('Language')}
        />
        <FeedbackRow />
        <OptionRow icon="help" label={t('profile.help')} onPress={() => go('Help')} />
        <OptionRow icon="document" label={t('profile.terms')} onPress={() => go('Terms')} />
        <OptionRow icon="logout" label={t('profile.logout')} onPress={() => void logout()} danger last />
      </View>

      <Pressable onPress={tap} hitSlop={12} style={styles.footer}>
        <Txt s={13} c={colors.ink2} align="center">
          {t('profile.footer', { version: APP_VERSION })}
        </Txt>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  content: { paddingTop: 4, paddingBottom: 20, gap: 14 },
  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 16,
    paddingLeft: 16,
    paddingRight: 14,
    borderRadius: 22,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: 60, height: 60 },
  headerText: { flex: 1, minWidth: 0, gap: 6 },
  verified: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 3,
    paddingLeft: 7,
    paddingRight: 9,
    borderRadius: 999,
    backgroundColor: colors.greenTint,
  },
  editBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { paddingVertical: 2 },
  options: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingHorizontal: 18,
  },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  optionLabel: { flex: 1 },
  footer: { minHeight: 32, justifyContent: 'center' },
});
