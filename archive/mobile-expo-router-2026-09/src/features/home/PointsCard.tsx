import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ChevronRightIcon, ClockIcon, PointsIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';

type Props = {
  balance: number;
  /** Server-computed (ADR-0003) — displayed, never derived from balance here. */
  valueInr: number;
  pendingPoints: number;
};

const formatNumber = (n: number) => n.toLocaleString('en-IN');

export function PointsCard({ balance, valueInr, pendingPoints }: Props) {
  const router = useRouter();

  return (
    <View style={styles.card}>
      <View style={styles.inner}>
        <View style={styles.topRow}>
          <View style={styles.labelGroup}>
            <View style={styles.iconBox}>
              <PointsIcon size={18} color={color.semantic.warning.border} strokeWidth={2.2} />
            </View>
            <Text style={styles.label}>MY POINTS</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/rewards')}
            style={({ pressed }) => [styles.viewRewards, pressed && styles.pressed]}
          >
            <Text style={styles.viewRewardsText}>View Rewards</Text>
            <ChevronRightIcon size={18} color={color.brand.primary} strokeWidth={2.4} />
          </Pressable>
        </View>
        <View style={styles.balanceRow}>
          <View style={styles.balanceGroup}>
            <Text style={styles.balance}>{formatNumber(balance)}</Text>
            <Text style={styles.balanceUnit}>Points</Text>
          </View>
          <View style={styles.valuePill}>
            <Text style={styles.valueText}>₹{formatNumber(valueInr)} Value</Text>
          </View>
        </View>
      </View>
      {pendingPoints > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/rewards/history', { withAnchor: true })}
          style={({ pressed }) => [styles.pendingBanner, pressed && styles.pressed]}
        >
          <ClockIcon size={18} color={color.semantic.warning.text} strokeWidth={2.2} />
          <Text style={styles.pendingText}>
            +{formatNumber(pendingPoints)} points pending dealer approval
          </Text>
          <ChevronRightIcon size={16} color={color.semantic.warning.text} strokeWidth={2.4} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: radius.xxl,
    overflow: 'hidden',
  },
  inner: {
    paddingTop: 14,
    paddingRight: 12,
    paddingBottom: 16,
    paddingLeft: 18,
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  labelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBox: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    backgroundColor: color.semantic.warning.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.extrabold,
    letterSpacing: 1.3,
  },
  viewRewards: {
    minHeight: 44,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewRewardsText: {
    color: color.brand.primary,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingRight: 6,
  },
  balanceGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  balance: {
    color: color.ink.primary,
    fontSize: 40,
    lineHeight: 40,
    letterSpacing: -0.8,
    fontFamily: font.family.extrabold,
  },
  balanceUnit: {
    color: color.ink.secondary,
    fontSize: 18,
    fontFamily: font.family.bold,
  },
  valuePill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: color.semantic.success.background,
    justifyContent: 'center',
  },
  valueText: {
    color: color.semantic.success.text,
    fontSize: 16,
    fontFamily: font.family.extrabold,
  },
  pendingBanner: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    backgroundColor: color.semantic.warning.background,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pendingText: {
    flex: 1,
    color: color.semantic.warning.text,
    fontSize: 14,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.7,
  },
});
