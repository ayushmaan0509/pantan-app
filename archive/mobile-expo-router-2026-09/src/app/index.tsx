import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, font, radius, spacing } from '../theme/tokens';

/**
 * Splash (spec/ui/screens.yaml electrician.Splash, route "/"). Prototype: the entire screen is
 * a single tappable surface through to Login — kept as-is, it's not a defect, just a simple
 * entry point.
 */
export default function Splash() {
  // Splash stays mounted under Login in the stack, so an unconditional light StatusBar here
  // would override the root's dark one on every later screen.
  const isFocused = useIsFocused();

  return (
    <Pressable
      style={styles.container}
      onPress={() => router.push('/login')}
      accessibilityRole="button"
      accessibilityLabel="Open Pantan Rewards"
    >
      {isFocused && <StatusBar style="light" />}
      <View style={styles.logoMark}>
        <Text style={styles.logoMarkText}>P</Text>
      </View>

      <View style={styles.titleBlock}>
        <Text style={styles.title}>Pantan Rewards</Text>
        <Text style={styles.subtitle}>Rewards for Electricians</Text>
      </View>

      <View style={styles.footer}>
        <View style={styles.dots}>
          <View style={[styles.dot, styles.dotActive]} />
          <View style={styles.dot} />
          <View style={styles.dot} />
        </View>
        <Text style={styles.tagline}>SCAN · EARN · REDEEM</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: color.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xl + spacing.sm,
  },
  logoMark: {
    width: 104,
    height: 104,
    borderRadius: radius.xxl + 7,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMarkText: {
    color: color.brand.primary,
    fontSize: 40,
    fontFamily: font.family.extrabold,
  },
  titleBlock: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    color: '#FFFFFF',
    fontSize: font.size.display,
    fontFamily: font.family.extrabold,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: font.size.bodyLarge,
    fontFamily: font.family.medium,
  },
  footer: {
    position: 'absolute',
    bottom: 64,
    alignItems: 'center',
    gap: spacing.lg,
  },
  dots: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  dotActive: {
    backgroundColor: '#FFFFFF',
  },
  tagline: {
    color: '#FFFFFF',
    fontSize: font.size.small,
    fontFamily: font.family.bold,
    letterSpacing: 2,
  },
});
