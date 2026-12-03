import { StyleSheet, Text, View } from 'react-native';

import { color, font } from '../../theme/tokens';
import { ActionButton } from './ActionButton';
import { formatNumber } from './ledger';

type Props = {
  balance: number;
  /** Server-computed (ADR-0003) — displayed, never derived from balance here. */
  valueInr: number;
  rewardValueInr: number;
  thresholdPoints: number;
  /** 0 when the balance already covers a redemption. */
  pointsNeeded: number;
  onRedeem: () => void;
};

export function BalanceCard({ balance, valueInr, rewardValueInr, thresholdPoints, pointsNeeded, onRedeem }: Props) {
  const canRedeem = pointsNeeded === 0;
  const minimumText = `Minimum ${formatNumber(thresholdPoints)} points to redeem`;

  return (
    <View style={styles.card} accessibilityLabel="My rewards balance">
      <View style={styles.summary}>
        <View style={styles.coin} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={styles.coinGlyph}>₹</Text>
        </View>
        <Text style={styles.label}>MY POINTS</Text>
        <Text style={styles.balance}>{formatNumber(balance)}</Text>
        <Text style={styles.worth}>
          Points · Worth <Text style={styles.worthValue}>₹{formatNumber(valueInr)}</Text>
        </Text>
      </View>
      <ActionButton
        label={`Redeem ₹${formatNumber(rewardValueInr)}`}
        onPress={onRedeem}
        disabled={!canRedeem}
        accessibilityHint={canRedeem ? undefined : `${formatNumber(pointsNeeded)} more points needed`}
      />
      <Text style={styles.caption}>
        {canRedeem ? minimumText : `${formatNumber(pointsNeeded)} more points to redeem ₹${formatNumber(rewardValueInr)}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: 24,
    paddingTop: 26,
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 20,
  },
  summary: {
    alignItems: 'center',
    gap: 6,
  },
  coin: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#F7D271',
    borderWidth: 3,
    borderColor: color.semantic.warning.border,
    boxShadow: 'inset 0 0 0 4px #FBE3A1, 0 4px 10px rgba(183,121,31,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  coinGlyph: {
    color: color.semantic.warning.text,
    fontSize: 28,
    fontFamily: font.family.extrabold,
  },
  label: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.extrabold,
    letterSpacing: 1.3,
  },
  balance: {
    alignSelf: 'stretch',
    textAlign: 'center',
    color: color.ink.primary,
    fontSize: 56,
    lineHeight: 56,
    letterSpacing: -1.12,
    fontFamily: font.family.extrabold,
  },
  worth: {
    color: color.ink.secondary,
    fontSize: 16,
    fontFamily: font.family.semibold,
    textAlign: 'center',
  },
  // <b> inside a 600 parent computes to 900 ("bolder"); 800 is the heaviest face loaded.
  worthValue: {
    color: color.semantic.success.textStrong,
    fontFamily: font.family.extrabold,
  },
  caption: {
    marginTop: -8,
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
});
