import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font, radius } from '../../theme/tokens';
import { MOCK_NOW, mockPromotions, PROMOTION_FILTERS, type PromotionFilter } from './mockOffers';
import { PromotionCard } from './PromotionCard';
import { PromotionHeroCard } from './PromotionHeroCard';

export function OffersScreen() {
  const [filter, setFilter] = useState<PromotionFilter>('all');

  const visible = useMemo(
    () => (filter === 'all' ? mockPromotions : mockPromotions.filter((p) => p.kind === filter)),
    [filter],
  );

  return (
    <ScreenContainer edges={['top']}>
      {/* Prototype header read "Offers & Updates"; unified with its nav label (spec Offers knownIssue). */}
      <BackHeader title="Offers & Announcements" />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroller}
        contentContainerStyle={styles.filters}
      >
        {PROMOTION_FILTERS.map(({ value, label }) => {
          const active = value === filter;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(value)}
              style={({ pressed }) => [
                styles.pill,
                active ? styles.pillActive : styles.pillInactive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {visible.map((promotion) =>
          promotion.rewardMultiplier != null ? (
            <PromotionHeroCard key={promotion.id} promotion={promotion} now={MOCK_NOW} />
          ) : (
            <PromotionCard key={promotion.id} promotion={promotion} />
          ),
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  filterScroller: {
    flexGrow: 0,
    flexShrink: 0,
  },
  filters: {
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  pill: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillActive: {
    backgroundColor: color.ink.primary,
  },
  pillInactive: {
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.fillMedium,
  },
  pillText: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  pillTextActive: {
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.7,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 12,
  },
});
