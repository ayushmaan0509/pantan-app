import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { color, font } from '../../theme/tokens';

type Props = {
  label: string;
  value: ReactNode;
  /** The last row of a group has no bottom divider. */
  last?: boolean;
};

/** Label / value line used in the Redeem sheet summary and the RedeemDone details card. */
export function DetailRow({ label, value, last }: Props) {
  return (
    <View style={[styles.row, !last && styles.divider]}>
      <Text style={styles.label}>{label}</Text>
      {typeof value === 'string' ? <Text style={styles.value}>{value}</Text> : value}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: color.surface.border,
  },
  label: {
    flexGrow: 1,
    flexShrink: 1,
    color: color.ink.secondary,
    fontSize: 15,
    fontFamily: font.family.regular,
  },
  value: {
    flexShrink: 1,
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
    textAlign: 'right',
  },
});
