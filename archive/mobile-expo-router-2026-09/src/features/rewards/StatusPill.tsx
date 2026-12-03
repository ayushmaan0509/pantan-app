import { StyleSheet, Text, View } from 'react-native';

import { CheckIcon, ClockIcon, CloseIcon } from '../../components/icons';
import { font, radius } from '../../theme/tokens';
import type { StatusTone } from './ledger';
import { toneColors } from './tones';

const TONE_ICON = { success: CheckIcon, danger: CloseIcon, warning: ClockIcon } as const;

/** Rounded status chip with a leading 15px icon (Recent Activity rows, RedeemDone status). */
export function StatusPill({ label, tone }: { label: string; tone: StatusTone }) {
  const { background, text } = toneColors[tone];
  const Icon = TONE_ICON[tone];

  return (
    <View style={[styles.pill, { backgroundColor: background }]}>
      <Icon size={15} color={text} strokeWidth={2.6} />
      <Text style={[styles.label, { color: text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 5,
    paddingRight: 10,
    paddingBottom: 5,
    paddingLeft: 8,
    borderRadius: radius.pill,
  },
  label: {
    fontSize: 13,
    fontFamily: font.family.bold,
  },
});
