import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import { ArrowRightIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font } from '../../theme/tokens';
import {
  BROCHURE_FILTERS,
  BROCHURES,
  categoryLabel,
  formatFileSize,
  type Brochure,
  type BrochureCategory,
} from './mockCatalogue';
import { ProductArt } from './ProductArt';

const FILTERS: { id: BrochureCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  ...BROCHURE_FILTERS,
];

/**
 * Product Brochures (spec/ui/screens.yaml electrician.Brochures). Fixes the prototype's known
 * issues: filter pills filter, and each brochure opens its own viewer.
 */
export function BrochuresScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState<BrochureCategory | 'all'>('all');
  const brochures = filter === 'all' ? BROCHURES : BROCHURES.filter((b) => b.category === filter);

  const open = (brochureId: string) =>
    router.push({ pathname: '/catalogue/brochures/[brochureId]', params: { brochureId } });

  return (
    <ScreenContainer edges={['top']}>
      <BackHeader title="Product Brochures" />
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
        >
          {FILTERS.map(({ id, label }) => {
            const active = filter === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setFilter(id)}
                style={({ pressed }) => [
                  styles.pill,
                  active ? styles.pillOn : styles.pillOff,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.pillText, active && styles.pillTextOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <ScrollView style={styles.flex} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {brochures.map((brochure) => (
          <BrochureCard key={brochure.id} brochure={brochure} onPress={() => open(brochure.id)} />
        ))}
      </ScrollView>
    </ScreenContainer>
  );
}

function BrochureCard({ brochure, onPress }: { brochure: Brochure; onPress: () => void }) {
  const { cover } = brochure;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View Brochure: ${brochure.title}, PDF, ${brochure.pageCount} pages`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.thumb}>
        <View style={[styles.thumbBand, cover.tone === 'dark' && styles.thumbBandDark]}>
          <Text style={styles.thumbBrand}>Pantan</Text>
        </View>
        <View style={styles.thumbArt}>
          <ProductArt category={cover.gallery[0]} size={56} />
        </View>
      </View>
      <View style={styles.cardText}>
        <Text style={styles.category}>{categoryLabel(brochure.category)}</Text>
        <Text style={styles.title}>{brochure.title}</Text>
        <Text style={styles.meta}>
          PDF · {brochure.pageCount} pages · {formatFileSize(brochure.fileSizeBytes)}
        </Text>
        <View style={styles.link}>
          <Text style={styles.linkText}>View Brochure</Text>
          <ArrowRightIcon size={18} color={color.brand.primary} strokeWidth={2.4} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  filters: {
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  pill: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  // Border in the fill colour keeps widths stable when the selection moves.
  pillOn: {
    backgroundColor: color.ink.primary,
    borderColor: color.ink.primary,
  },
  pillOff: {
    backgroundColor: color.surface.card,
    borderColor: color.surface.fillMedium,
  },
  pillText: {
    color: color.ink.primary,
    fontSize: 15,
    fontFamily: font.family.bold,
  },
  pillTextOn: {
    color: '#FFFFFF',
  },
  list: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    gap: 14,
    padding: 12,
    borderRadius: 20,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  thumb: {
    width: 76,
    height: 100,
    borderRadius: 10,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    overflow: 'hidden',
  },
  thumbBand: {
    height: 26,
    paddingHorizontal: 8,
    justifyContent: 'center',
    backgroundColor: color.brand.primary,
  },
  thumbBandDark: {
    backgroundColor: color.ink.primary,
  },
  thumbBrand: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: font.family.extrabold,
  },
  thumbArt: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: {
    flex: 1,
    gap: 3,
  },
  category: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.bold,
  },
  title: {
    color: color.ink.primary,
    fontSize: 17,
    lineHeight: 21.25,
    fontFamily: font.family.bold,
  },
  meta: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
  link: {
    marginTop: 'auto',
    alignSelf: 'flex-start',
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  linkText: {
    color: color.brand.primary,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.7,
  },
});
