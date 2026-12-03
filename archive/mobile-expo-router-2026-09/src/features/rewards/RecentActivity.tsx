import { StyleSheet, Text, View } from 'react-native';

import { color, font } from '../../theme/tokens';
import { describeEntry, formatNumber, type LedgerEntry } from './ledger';
import { StatusPill } from './StatusPill';
import { pointsToneStyle } from './tones';

/** The compact ledger card on My Rewards (the prototype's 3-row "Recent Activity"). */
export function RecentActivity({ entries }: { entries: LedgerEntry[] }) {
  return (
    <View style={styles.card}>
      {entries.length === 0 ? (
        <Text style={styles.empty}>No reward activity yet. Scan a product to start earning.</Text>
      ) : (
        entries.map((entry, i) => {
          const d = describeEntry(entry);
          return (
            <View key={entry.key} style={[styles.row, i < entries.length - 1 && styles.divider]}>
              <View style={styles.text}>
                <Text style={styles.title}>{d.title}</Text>
                <Text style={styles.date}>{entry.item.dateLabel}</Text>
              </View>
              <View style={styles.trailing}>
                <Text style={[styles.points, pointsToneStyle[d.pointsTone]]}>
                  {d.sign}
                  {formatNumber(d.points)}
                </Text>
                <StatusPill label={d.status.label} tone={d.status.tone} />
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    borderRadius: 20,
    paddingHorizontal: 18,
  },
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
  text: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  date: {
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
  },
  trailing: {
    alignItems: 'flex-end',
    gap: 6,
  },
  points: {
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  empty: {
    paddingVertical: 18,
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
});
