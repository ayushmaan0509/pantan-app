import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, font } from '../theme/tokens';
import { GiftIcon, HomeIcon, ScanIcon, UserIcon } from './icons';

// Prototype's bar is a fixed 84px (with 16px bottom padding); buttons stretch to fill it.
const BAR_HEIGHT = 84;

type IconComponent = ComponentType<{ size?: number; color: string; strokeWidth?: number }>;

const TAB_META: Record<string, { label: string; Icon: IconComponent }> = {
  '(home)': { label: 'Home', Icon: HomeIcon },
  '(rewards)': { label: 'Rewards', Icon: GiftIcon },
  '(profile)': { label: 'Profile', Icon: UserIcon },
};

/**
 * The prototype's bottom bar: Home · Scan · Rewards · Profile. Scan isn't a tab — it's an action
 * that pushes the full-screen scanner over the tabs, so it's injected here between Home and
 * Rewards rather than registered as a tab route. It's never the current tab, so it uses the
 * inactive style; the prototype's always-red Scan read as permanently selected (screens.yaml).
 */
export function TabBar({ state, navigation, insets }: BottomTabBarProps) {
  const router = useRouter();

  const tabButtons = state.routes.map((route, i) => {
    const meta = TAB_META[route.name];
    if (!meta) return null;
    const focused = state.index === i;
    const tint = focused ? color.brand.primary : color.ink.secondary;

    const onPress = () => {
      const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
    };

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        aria-selected={focused}
        accessibilityLabel={meta.label}
        onPress={onPress}
        style={[styles.button, focused && styles.buttonActive]}
      >
        <meta.Icon size={24} color={tint} strokeWidth={focused ? 2.2 : 2} />
        <Text style={[styles.label, { color: tint }]}>{meta.label}</Text>
      </Pressable>
    );
  });

  const scanButton = (
    <Pressable
      key="scan"
      accessibilityRole="button"
      accessibilityLabel="Scan"
      onPress={() => router.push('/scan')}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <ScanIcon size={24} color={color.ink.secondary} strokeWidth={2} />
      <Text style={[styles.label, { color: color.ink.secondary }]}>Scan</Text>
    </Pressable>
  );

  const [homeButton, ...restButtons] = tabButtons;
  const bottomPadding = Math.max(16, insets.bottom);

  return (
    <View
      style={[styles.bar, { height: BAR_HEIGHT - 16 + bottomPadding, paddingBottom: bottomPadding }]}
    >
      {homeButton}
      {scanButton}
      {restButtons}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 8,
    paddingHorizontal: 12,
    backgroundColor: color.surface.card,
    borderTopWidth: 1,
    borderTopColor: color.surface.border,
  },
  button: {
    flex: 1,
    minHeight: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  buttonActive: {
    backgroundColor: color.brand.tint,
  },
  pressed: {
    backgroundColor: color.brand.tint,
  },
  label: {
    fontSize: 13,
    fontFamily: font.family.bold,
  },
});
