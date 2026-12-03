import type { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icons';
import { colors, radii } from '@/theme';

import { Txt } from './Txt';

type CardProps = PropsWithChildren<{
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}>;

/** White card, 1 px line border, radius 20, padding 18 (build spec §6.3). */
export function Card({ children, style, onPress, accessibilityLabel }: CardProps) {
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [styles.card, style, pressed && styles.pressed]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

/** "Section title" row: h2 18/800 with an optional right link ("See all"). */
export function SectionHeader({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Txt s={18} w={800} accessibilityRole="header">
        {title}
      </Txt>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} style={styles.sectionAction} accessibilityRole="link">
          <Txt s={15} w={700} c={colors.red}>
            {action}
          </Txt>
          <Icon name="chevronRight" size={18} color={colors.red} strokeWidth={2.4} />
        </Pressable>
      ) : null}
    </View>
  );
}

type RowProps = {
  icon?: IconName;
  label: string;
  value?: string;
  /** Custom right side (e.g. a StatusChip). */
  right?: React.ReactNode;
  last?: boolean;
};

/** Label/value row inside a <Rows> card: icon 22, label 15 ink2, value 16/700 right. */
export function Row({ icon, label, value, right, last }: RowProps) {
  return (
    <View style={[styles.row, !last && styles.rowDivider]}>
      {icon ? <Icon name={icon} size={22} color={colors.ink2} /> : null}
      <Txt s={15} c={colors.ink2} style={styles.rowLabel}>
        {label}
      </Txt>
      {right ?? (
        <Txt s={16} w={700} align="right" style={styles.rowValue}>
          {value}
        </Txt>
      )}
    </View>
  );
}

/** Card holding Rows: padding 4/18, rows separated by line dividers. */
export function Rows({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.rows, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    padding: 18,
  },
  pressed: { opacity: 0.9 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  sectionAction: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  rows: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    paddingVertical: 4,
    paddingHorizontal: 18,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  rowLabel: { flex: 1 },
  rowValue: { flexShrink: 1 },
});
