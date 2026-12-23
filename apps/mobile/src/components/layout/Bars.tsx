import { useNavigation } from '@react-navigation/native';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { go, goHome } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { PantanLockup } from '@/components/illustrations';
import { Txt } from '@/components/ui';
import { DEMO_MODE } from '@/config/app';
import { useUnreadCount } from '@/hooks/api';
import { useUi } from '@/store/ui';
import { colors } from '@/theme';

/**
 * Role home AppBar (build spec §6.3): red, 48 | 1fr | 48 grid, padding 10/12.
 * Hamburger opens the SideMenu, the white Pantan lockup goes Home (long-press 1.5 s opens the
 * Demo Panel in demo builds), bell opens Notifications with a yellow dot when unread.
 */
export function AppBar() {
  const { t } = useTranslation('common');
  const openMenu = useUi((s) => s.openMenu);
  const openDemo = useUi((s) => s.openDemo);
  const unread = useUnreadCount();
  return (
    <View style={styles.appBar}>
      <Pressable onPress={openMenu} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={t('appBar.openMenu')}>
        <Icon name="menu" size={28} color={colors.white} strokeWidth={2.2} />
      </Pressable>
      <Pressable
        onPress={() => goHome()}
        onLongPress={DEMO_MODE ? openDemo : undefined}
        delayLongPress={1500}
        style={styles.logo}
        accessibilityRole="button"
        accessibilityLabel={t('appBar.home')}
      >
        <PantanLockup height={40} />
      </Pressable>
      <Pressable
        onPress={() => go('Notifications')}
        style={styles.iconBtn}
        accessibilityRole="button"
        accessibilityLabel={unread ? t('appBar.notificationsNew', { count: unread }) : t('appBar.notifications')}
      >
        <Icon name="bell" size={26} color={colors.white} />
        {unread ? <View style={styles.dot} /> : null}
      </Pressable>
    </View>
  );
}

/**
 * The big page title under the AppBar on tab screens other than Home (Rewards, Profile), with a
 * back arrow that returns Home (owner feedback, ADR-0014).
 */
export function TabTitle({ title }: { title: string }) {
  const { t } = useTranslation('common');
  return (
    <View style={styles.tabTitle}>
      <Pressable
        onPress={() => goHome()}
        hitSlop={8}
        style={styles.tabBack}
        accessibilityRole="button"
        accessibilityLabel={t('actions.back')}
      >
        <Icon name="arrowLeft" size={26} color={colors.ink} />
      </Pressable>
      <Txt s={24} w={800} accessibilityRole="header" style={styles.tabTitleText} numberOfLines={1}>
        {title}
      </Txt>
    </View>
  );
}

type TopBarProps = {
  title: string;
  /** Second line under the title (PDF viewer "Page 1 of 16"). */
  subtitle?: string;
  /** Red (default) or the dark scanner/PDF bar. */
  variant?: 'red' | 'dark';
  right?: ReactNode;
  /** Defaults to navigation back. Success screens pass goHome. */
  onBack?: () => void;
  /** Hide the back button (rare). */
  noBack?: boolean;
};

/** Inner-screen top bar: height 64, back arrow 26 in a 48 target, title 20/800 white. */
export function TopBar({ title, subtitle, variant = 'red', right, onBack, noBack }: TopBarProps) {
  const nav = useNavigation();
  const { t } = useTranslation('common');
  return (
    <View style={[styles.topBar, { backgroundColor: variant === 'dark' ? colors.cameraDark : colors.red }]}>
      {noBack ? null : (
        <Pressable
          onPress={onBack ?? (() => (nav.canGoBack() ? nav.goBack() : goHome()))}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={t('actions.back')}
        >
          <Icon name="arrowLeft" size={26} color={colors.white} />
        </Pressable>
      )}
      <View style={styles.titleWrap}>
        <Txt s={20} w={800} c={colors.white} numberOfLines={1} accessibilityRole="header">
          {title}
        </Txt>
        {subtitle ? (
          <Txt s={12.5} w={600} c="rgba(255,255,255,0.7)">
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** 48×48 white icon button for TopBar `right` slots. */
export function TopBarButton({ icon, onPress, label }: { icon: Parameters<typeof Icon>[0]['name']; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={24} color={colors.white} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.red,
  },
  logo: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  iconBtn: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    top: 10,
    right: 11,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.bellDot,
    borderWidth: 2,
    borderColor: colors.red,
  },
  topBar: { height: 64, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12 },
  titleWrap: { flex: 1, minWidth: 0 },
  tabTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 12,
    paddingLeft: 10,
    paddingRight: 20,
    paddingBottom: 6,
    backgroundColor: colors.bg,
  },
  tabBack: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabTitleText: { flex: 1 },
});
