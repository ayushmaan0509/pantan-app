import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icons';
import { Txt } from '@/components/ui';
import { colors } from '@/theme';

/**
 * Rewards "How it works": three icon steps joined by red arrows; the last step's bubble is red
 * (BS §9.3 #21, §9.4 #40, §9.5 #48).
 */
export function HowItWorksSteps({ steps }: { steps: { icon: IconName; label: string }[] }) {
  return (
    <View style={styles.row} accessibilityRole="list">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <Fragment key={i}>
            {i > 0 ? (
              <View style={styles.arrow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Icon name="arrowRight" size={18} color={colors.red} strokeWidth={2.4} />
              </View>
            ) : null}
            <View style={styles.step}>
              <View style={[styles.bubble, last && styles.bubbleLast]}>
                <Icon name={s.icon} size={24} color={last ? colors.red : colors.ink} />
              </View>
              <Txt s={13} w={700} lh={1.25} align="center">
                {s.label}
              </Txt>
            </View>
          </Fragment>
        );
      })}
    </View>
  );
}

/** Redeem "How it works": numbered rows; the highlighted step's number is red on red tint. */
export function NumberedSteps({
  steps,
  highlight,
}: {
  steps: { title: string; subtitle: string }[];
  highlight?: number;
}) {
  return (
    <View style={styles.card}>
      {steps.map((s, i) => {
        const hot = i === highlight;
        return (
          <View key={i} style={[styles.numRow, i < steps.length - 1 && styles.divider]}>
            <View style={[styles.num, hot && styles.numHot]}>
              <Txt s={15} w={800} c={hot ? colors.red : colors.ink}>
                {i + 1}
              </Txt>
            </View>
            <View style={styles.numText}>
              <Txt s={15} w={700}>
                {s.title}
              </Txt>
              <Txt s={13} c={colors.ink2}>
                {s.subtitle}
              </Txt>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 2,
    paddingTop: 18,
    paddingHorizontal: 10,
    paddingBottom: 16,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  step: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8 },
  bubble: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleLast: { backgroundColor: colors.redTint },
  arrow: { height: 48, justifyContent: 'center' },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 20,
    paddingVertical: 4,
    paddingHorizontal: 18,
  },
  numRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  num: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numHot: { backgroundColor: colors.redTint },
  numText: { flex: 1, gap: 2 },
});
