import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import { GiftIcon, PointsIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useMockStore } from '../../mocks/mockStore';
import { color, font, radius } from '../../theme/tokens';
import { HistoryRow } from './HistoryRow';
import { buildLedger, groupByMonth, type LedgerFilter } from './ledger';

const FILTERS: { key: LedgerFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'earned', label: 'Earned' },
  { key: 'redeemed', label: 'Redeemed' },
];

const EMPTY_COPY: Record<LedgerFilter, { title: string; body: string }> = {
  all: {
    title: 'No reward activity yet',
    body: 'Approved product rewards and your redemptions will show up here.',
  },
  earned: {
    title: 'No earned points yet',
    body: 'Scan a product QR code. Points show up here once your dealer reviews the claim.',
  },
  redeemed: {
    title: 'No redemptions yet',
    body: 'Cash rewards you redeem at your dealer will show up here.',
  },
};

export function HistoryScreen() {
  const claims = useMockStore((s) => s.claims);
  const redemptions = useMockStore((s) => s.redemptions);
  const [filter, setFilter] = useState<LedgerFilter>('all');

  const months = useMemo(
    () => groupByMonth(buildLedger(claims, redemptions, filter)),
    [claims, redemptions, filter],
  );

  return (
    <ScreenContainer edges={['top']}>
      <BackHeader title="Reward History" />
      <View style={styles.filters} accessibilityLabel="Filter">
        {FILTERS.map(({ key, label }) => {
          const selected = key === filter;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilter(key)}
              style={({ pressed }) => [
                styles.filter,
                selected ? styles.filterOn : styles.filterOff,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.filterText, selected && styles.filterTextOn]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {months.length === 0 ? (
          <EmptyState filter={filter} />
        ) : (
          months.map((month, i) => (
            <View key={month.monthLabel}>
              {/* After the first group the previous row's 8px margin collapses into this 12px one in CSS. */}
              <Text style={[styles.month, i > 0 && styles.monthAfterRows]} accessibilityRole="header">
                {month.monthLabel}
              </Text>
              {month.entries.map((entry) => (
                <HistoryRow key={entry.key} entry={entry} />
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

function EmptyState({ filter }: { filter: LedgerFilter }) {
  const { title, body } = EMPTY_COPY[filter];
  const Icon = filter === 'redeemed' ? GiftIcon : PointsIcon;

  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon size={24} color={color.ink.secondary} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  filters: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  filter: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  filterOn: {
    backgroundColor: color.ink.primary,
  },
  filterOff: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.fillMedium,
  },
  filterText: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  filterTextOn: {
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.7,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  month: {
    marginTop: 12,
    marginBottom: 8,
    color: color.ink.secondary,
    fontSize: 14,
    letterSpacing: 0.84,
    fontFamily: font.family.extrabold,
  },
  monthAfterRows: {
    marginTop: 4,
  },
  empty: {
    marginTop: 12,
    padding: 24,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    alignItems: 'center',
    gap: 8,
  },
  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
    textAlign: 'center',
  },
  emptyBody: {
    color: color.ink.secondary,
    fontSize: 14,
    lineHeight: 21,
    fontFamily: font.family.regular,
    textAlign: 'center',
  },
});
