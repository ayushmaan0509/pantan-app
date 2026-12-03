import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { go, roleRoute } from '@/app/navigation/nav';
import { NEUTRAL_TAB_ROUTES, type RouteName } from '@/app/navigation/routes';
import { Icon, type IconName } from '@/components/icons';
import { Txt } from '@/components/ui';
import { useFeature } from '@/hooks/api';
import { useRole } from '@/store/session';
import { colors, shadows } from '@/theme';

const TABS: Record<string, { icon: IconName; label: string }> = {
  HomeTab: { icon: 'home', label: 'tabs.home' },
  ProductsTab: { icon: 'grid', label: 'tabs.products' },
  RewardsTab: { icon: 'gift', label: 'tabs.rewards' },
  ProfileTab: { icon: 'user', label: 'tabs.profile' },
};

/**
 * Bottom tab bar (build spec §6.3): white, 80 tall, 5 columns. Active tab = 52×32 redTint pill
 * with red icon and 800 label. Centre = raised 62 dp red circle (white 4 dp border, glow),
 * 30 dp above the bar: Scan (electrician), Scan → DealerScan (dealer), My QR → DistQR
 * (distributor). The highlight follows the focused screen, so pushed screens keep their
 * parent tab lit and NEUTRAL_TAB_ROUTES (DealerQR, requests…) light none.
 */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const { t } = useTranslation('common');
  const insets = useSafeAreaInsets();
  const role = useRole() ?? 'ELECTRICIAN';

  const focusedTab = state.routes[state.index];
  const nested = focusedTab.state;
  const focusedScreen = nested?.routes[nested.index ?? 0]?.name as RouteName | undefined;
  const neutral = focusedScreen ? NEUTRAL_TAB_ROUTES.includes(focusedScreen) : false;

  // ADR-0012 §4: with the catalogue paused, the Products tab is hidden.
  const catalogue = useFeature('catalogue');

  const centerLabel = role === 'DISTRIBUTOR' ? t('tabs.myQr') : t('tabs.scan');
  const centerA11y = role === 'DISTRIBUTOR' ? 'Show my QR code' : role === 'DEALER' ? 'Scan distributor QR' : 'Scan product';

  return (
    <View style={[styles.bar, { height: 80 + insets.bottom, paddingBottom: 12 + insets.bottom }]}>
      {state.routes.map((route, i) => {
        if (route.name === 'CenterTab') {
          return (
            <Pressable
              key={route.key}
              onPress={() => go(roleRoute('center'))}
              style={styles.center}
              accessibilityRole="button"
              accessibilityLabel={centerA11y}
            >
              <View style={styles.centerCircle}>
                <Icon name="scan" size={28} color={colors.white} strokeWidth={2.3} />
              </View>
              <Txt s={12} w={800} c={colors.red}>
                {centerLabel}
              </Txt>
            </Pressable>
          );
        }
        if (route.name === 'ProductsTab' && !catalogue) return null;
        const tab = TABS[route.name];
        const active = i === state.index && !neutral;
        const tint = active ? colors.red : colors.ink2;
        return (
          <Pressable
            key={route.key}
            onPress={() => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (event.defaultPrevented) return;
              if (i !== state.index || neutral) {
                // Re-tapping the tab from a neutral screen returns to the tab's root.
                navigation.navigate(route.name, neutral && i === state.index ? { screen: roleRootFor(route.name, role) } : undefined);
              }
            }}
            style={styles.tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={t(tab.label)}
          >
            <View style={[styles.pill, active && styles.pillOn]}>
              <Icon name={tab.icon} size={24} color={tint} strokeWidth={active ? 2.3 : 2} />
            </View>
            <Txt s={12} w={active ? 800 : 700} c={tint}>
              {t(tab.label)}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

function roleRootFor(tab: string, role: 'ELECTRICIAN' | 'DEALER' | 'DISTRIBUTOR'): RouteName {
  if (tab === 'HomeTab') return roleRoute('home', role);
  if (tab === 'RewardsTab') return roleRoute('rewards', role);
  if (tab === 'ProfileTab') return roleRoute('profile', role);
  return 'Catalogue';
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 6,
    paddingHorizontal: 6,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    ...shadows.tabBar,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 56 },
  pill: { width: 52, height: 32, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.redTint },
  center: { flex: 1, alignItems: 'center', gap: 4, marginTop: -30 },
  centerCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.red,
    borderWidth: 4,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.centerTab,
  },
});
