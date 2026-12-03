import { useRouter } from 'expo-router';
import { Fragment, type ComponentType } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  ArrowRightIcon,
  ChevronRightIcon,
  GiftIcon,
  PointsIcon,
  ScanIcon,
  StoreIcon,
} from '../../components/icons';
import { color, font } from '../../theme/tokens';

type Step = {
  label: string;
  Icon: ComponentType<{ size?: number; color: string; strokeWidth?: number }>;
  highlight?: boolean;
};

const STEPS: Step[] = [
  { label: 'Scan', Icon: ScanIcon },
  { label: 'Dealer approves', Icon: StoreIcon },
  { label: 'Earn points', Icon: PointsIcon },
  { label: 'Redeem', Icon: GiftIcon, highlight: true },
];

export function HowItWorks() {
  const router = useRouter();

  return (
    <View style={styles.card}>
      <View style={styles.steps} accessibilityRole="list" accessibilityLabel="How it works">
        {STEPS.map(({ label, Icon, highlight }, i) => (
          <Fragment key={label}>
            {i > 0 && (
              <View style={styles.arrow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <ArrowRightIcon size={18} color={color.brand.primary} strokeWidth={2.4} />
              </View>
            )}
            <View style={styles.step} accessible accessibilityLabel={`Step ${i + 1}: ${label}`}>
              <View style={[styles.iconCircle, highlight && styles.iconCircleHighlight]}>
                <Icon size={24} color={highlight ? color.brand.primary : color.ink.primary} />
              </View>
              <Text style={styles.label}>{label}</Text>
            </View>
          </Fragment>
        ))}
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Know more about how rewards work"
        onPress={() => router.push('/rewards/how-it-works')}
        style={({ pressed }) => [styles.knowMore, pressed && styles.pressed]}
      >
        <Text style={styles.knowMoreText}>Know more</Text>
        <ChevronRightIcon size={18} color={color.brand.primary} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    overflow: 'hidden',
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 2,
    paddingTop: 18,
    paddingHorizontal: 10,
    paddingBottom: 16,
  },
  step: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleHighlight: {
    backgroundColor: color.brand.tint,
  },
  label: {
    color: color.ink.primary,
    fontSize: 13,
    lineHeight: 16.25,
    fontFamily: font.family.bold,
    textAlign: 'center',
  },
  arrow: {
    height: 48,
    justifyContent: 'center',
  },
  knowMore: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 48,
    borderTopWidth: 1,
    borderTopColor: color.surface.border,
  },
  knowMoreText: {
    color: color.brand.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  pressed: {
    backgroundColor: color.brand.tint,
  },
});
