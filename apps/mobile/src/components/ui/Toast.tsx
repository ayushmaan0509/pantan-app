import { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useUi } from '@/store/ui';
import { colors, shadows } from '@/theme';

import { Txt } from './Txt';

const DURATION = 2500;

/**
 * Dark pill above the tab bar, 2.5 s (build spec §8). Mounted once at the app root; trigger it
 * with `toast('…')` from '@/store/ui'.
 */
export function ToastHost() {
  const current = useUi((s) => s.toast);
  const hide = useUi((s) => s.hideToast);
  const insets = useSafeAreaInsets();
  const opacity = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    if (!current) return;
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
    const timer = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => hide());
    }, DURATION);
    return () => clearTimeout(timer);
  }, [current, hide, opacity]);

  if (!current) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.toast, { bottom: 96 + insets.bottom, opacity }]}
    >
      <Txt s={15} w={600} c={colors.white} align="center">
        {current.message}
      </Txt>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: colors.ink,
    zIndex: 1000,
    elevation: 20,
    ...shadows.toast,
  },
});
