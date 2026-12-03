import { StyleSheet, Text, View } from 'react-native';

import { GiftIcon, PointsIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';
import { describeEntry, formatNumber, type LedgerEntry } from './ledger';
import { pointsToneStyle, toneColors } from './tones';

export function HistoryRow({ entry }: { entry: LedgerEntry }) {
  const d = describeEntry(entry);
  const tone = toneColors[d.status.tone];
  const isClaim = entry.kind === 'claim';

  return (
    <View style={styles.row}>
      <View style={[styles.iconBox, isClaim ? styles.iconBoxClaim : styles.iconBoxRedemption]}>
        {isClaim ? (
          <PointsIcon size={24} color={color.semantic.warning.border} />
        ) : (
          <GiftIcon size={24} color={color.ink.primary} />
        )}
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{d.title}</Text>
        <Text style={styles.subtitle}>{d.subtitle}</Text>
        <Text style={styles.date}>{entry.item.dateLabel}</Text>
      </View>
      <View style={styles.trailing}>
        <Text style={[styles.points, pointsToneStyle[d.pointsTone]]} numberOfLines={1}>
          {d.sign}
          {formatNumber(d.points)} Points
        </Text>
        <View style={[styles.pill, { backgroundColor: tone.background }]}>
          <Text style={[styles.pillText, { color: tone.text }]} numberOfLines={1}>
            {d.status.label}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginBottom: 8,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  iconBox: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxClaim: {
    backgroundColor: color.semantic.warning.background,
  },
  iconBoxRedemption: {
    backgroundColor: color.surface.fillLight,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  title: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  subtitle: {
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 18.9,
    fontFamily: font.family.regular,
  },
  date: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
  trailing: {
    alignItems: 'flex-end',
    gap: 8,
  },
  points: {
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  pill: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  pillText: {
    fontSize: 13,
    fontFamily: font.family.bold,
  },
});
