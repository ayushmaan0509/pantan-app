import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { ArrowRightIcon, CameraIcon } from '../../components/icons';
import { brandAlpha, color, font } from '../../theme/tokens';

const BORDER_WIDTH = 2;
const RADIUS = 22;
const LOOP_MS = 2000;
const SHEEN_WIDTH = 110;
const SHEEN_SWEEP_MS = 800;
const SHEEN_PAUSE_MS = 1000;

/**
 * White card with a brand-red highlight that travels around its border, and a soft sheen that
 * sweeps across its face (screens.yaml Main knownIssues — replaces the prototype's solid red
 * card). The border highlight is a wedge rotating behind the card; the card itself covers all of
 * it except the border-width ring.
 */
export function ScanCta() {
  const router = useRouter();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [spin] = useState(() => new Animated.Value(0));
  const [sheen] = useState(() => new Animated.Value(0));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.parallel([
      Animated.loop(
        Animated.timing(spin, {
          toValue: 1,
          duration: LOOP_MS,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ),
      Animated.loop(
        Animated.sequence([
          Animated.timing(sheen, {
            toValue: 1,
            duration: SHEEN_SWEEP_MS,
            easing: Easing.inOut(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.delay(SHEEN_PAUSE_MS),
        ]),
      ),
    ]);
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, spin, sheen]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ width, height });
  };

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  // The rotating square must cover the card's corners at every angle, so it's the diagonal.
  const side = size ? Math.ceil(Math.hypot(size.width, size.height)) : 0;
  const c = side / 2;
  const sheenX = sheen.interpolate({
    inputRange: [0, 1],
    outputRange: [-SHEEN_WIDTH * 1.5, (size?.width ?? 0) + SHEEN_WIDTH * 0.5],
  });

  return (
    <View style={styles.frame} onLayout={onLayout}>
      {size && !reduceMotion && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: side,
            height: side,
            left: (size.width - side) / 2,
            top: (size.height - side) / 2,
            transform: [{ rotate }],
          }}
        >
          <Svg width={side} height={side}>
            <Defs>
              <LinearGradient id="beam" x1={c} y1="0" x2={side} y2="0" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={color.brand.primary} stopOpacity="0" />
                <Stop offset="0.55" stopColor={color.brand.primary} stopOpacity="1" />
                <Stop offset="1" stopColor={color.brand.primary} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Path d={`M${c} ${c} L${c} 0 L${side} 0 Z`} fill="url(#beam)" />
          </Svg>
        </Animated.View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Scan Product. Scan the product QR to earn points"
        onPress={() => router.push('/scan')}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      >
        {size && !reduceMotion && (
          <Animated.View
            pointerEvents="none"
            style={[styles.sheen, { transform: [{ translateX: sheenX }, { skewX: '-20deg' }] }]}
          >
            <Svg width={SHEEN_WIDTH} height="100%">
              <Defs>
                <LinearGradient id="sheen" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor={color.brand.primary} stopOpacity="0" />
                  <Stop offset="0.5" stopColor={color.brand.primary} stopOpacity="0.1" />
                  <Stop offset="1" stopColor={color.brand.primary} stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect width={SHEEN_WIDTH} height="100%" fill="url(#sheen)" />
            </Svg>
          </Animated.View>
        )}
        <View style={styles.iconBox}>
          <CameraIcon size={34} color={color.brand.primary} strokeWidth={2} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>Scan Product</Text>
          <Text style={styles.subtitle}>Scan the product QR to earn points</Text>
        </View>
        <View style={styles.arrow}>
          <ArrowRightIcon size={22} color="#FFFFFF" strokeWidth={2.6} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: RADIUS,
    padding: BORDER_WIDTH,
    overflow: 'hidden',
    backgroundColor: brandAlpha(0.14),
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 20 - BORDER_WIDTH,
    paddingHorizontal: 18 - BORDER_WIDTH,
    borderRadius: RADIUS - BORDER_WIDTH,
    backgroundColor: color.surface.card,
    overflow: 'hidden',
  },
  sheen: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: SHEEN_WIDTH,
  },
  pressed: {
    backgroundColor: color.brand.tint,
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: color.brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 4,
  },
  title: {
    color: color.ink.primary,
    fontSize: 22,
    fontFamily: font.family.extrabold,
  },
  subtitle: {
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 18.9,
    fontFamily: font.family.regular,
  },
  arrow: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
