import { useEffect, useId, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { now } from '@/api';
import { Icon, type IconName } from '@/components/icons';
import { Txt } from '@/components/ui';
import { colors } from '@/theme';

/* Small building blocks shared by the home-area components and screens. */

/**
 * Current demo-clock time, re-rendering every `ms` (countdowns, "Ends in", BUILD_CONVENTIONS §5:
 * 30–60 s). Reads `now()` at render, so a demo-panel time travel shows on the next tick or render.
 */
export function useNow(ms = 60_000): Date {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now();
}

type Stops = readonly (readonly [offset: number, color: string])[];

/**
 * CSS `radial-gradient(RX RY at CX CY, …)` as an absolutely positioned SVG filling its parent.
 * Values are fractions of the box (0.88 = 88%). The parent clips it (overflow hidden + radius).
 */
export function RadialFill({
  cx,
  cy,
  rx,
  ry,
  stops,
}: {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  stops: Stops;
}) {
  const id = 'rg' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <RadialGradient
          id={id}
          cx={`${cx * 100}%`}
          cy={`${cy * 100}%`}
          fx={`${cx * 100}%`}
          fy={`${cy * 100}%`}
          rx={`${rx * 100}%`}
          ry={`${ry * 100}%`}
          gradientUnits="objectBoundingBox"
        >
          {stops.map(([o, c]) => (
            <Stop key={o} offset={o} stopColor={c} stopOpacity={1} />
          ))}
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/** Banner/hero red: radial-gradient(130% 120% at 88% 12%, #EC3A55 0%, #C8102E 46%, #9A0B23 100%). */
export const BANNER_STOPS: Stops = [
  [0, colors.bannerLight],
  [0.46, colors.red],
  [1, colors.bannerDark],
];

/**
 * A one-sided dashed rule. Android draws single-side dashed borders solid, so this clips the top
 * edge of a fully dashed box instead.
 */
export function DashedLine({ color = colors.idDashed, width = 1.5 }: { color?: string; width?: number }) {
  return (
    <View style={{ height: width, overflow: 'hidden' }}>
      <View style={{ height: width * 4, borderWidth: width, borderColor: color, borderStyle: 'dashed' }} />
    </View>
  );
}

/** The HTML's half-width secondary buttons (Copy ID / Share / Download): 46–48 tall, radius 16. */
export function OutlineButton({
  icon,
  label,
  onPress,
  height = 48,
  disabled,
  style,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  height?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [
        styles.outline,
        { height },
        disabled && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      <Icon name={icon} size={22} color={colors.ink} />
      <Txt s={17} w={700}>
        {label}
      </Txt>
    </Pressable>
  );
}

const COIN_STOPS: Stops = [
  [0, colors.coin[0]],
  [0.38, colors.coin[1]],
  [0.72, colors.coin[2]],
  [1, colors.coin[3]],
];

/**
 * Gold coin (BS §6.1): radial gold `circle at 35% 30%`, white 4 dp border at 70%, outer and
 * inset shadows, red big text (40/800) over small text (11/800, tracking .1).
 */
export function GoldCoin({ big, small, size = 100 }: { big: string; small: string; size?: number }) {
  const r = size / 2;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.coinShadow, { width: size, height: size, borderRadius: r }]}
    >
      <View style={[styles.coinClip, { borderRadius: r }]}>
        {/* circle, farthest-corner from (35%,30%) ≈ 0.93 of the box */}
        <RadialFill cx={0.35} cy={0.3} rx={0.93} ry={0.93} stops={COIN_STOPS} />
      </View>
      <View style={[StyleSheet.absoluteFill, styles.coinInset, { borderRadius: r }]} pointerEvents="none" />
      <View style={[StyleSheet.absoluteFill, styles.coinRing, { borderRadius: r }]} pointerEvents="none" />
      <Txt s={40} w={800} lh={0.95} ls={-0.03} c={colors.red} numberOfLines={1}>
        {big}
      </Txt>
      <Txt s={11} w={800} ls={0.1} c={colors.red} numberOfLines={1}>
        {small}
      </Txt>
    </View>
  );
}

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const;

const styles = StyleSheet.create({
  outline: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.85 },
  coinShadow: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.coin[2],
    boxShadow: '0 10px 22px rgba(80,0,10,0.35)',
  },
  coinClip: { ...FILL, overflow: 'hidden' },
  coinInset: { boxShadow: 'inset 0 -4px 10px rgba(180,110,10,0.25)' },
  coinRing: { borderWidth: 4, borderColor: 'rgba(255,255,255,0.7)' },
});
