import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import type { CategoryPdf, ProductKind } from '@/api';
import { Icon } from '@/components/icons';
import { categorySample, ProductArt, ProductIcon } from '@/components/illustrations';
import { Skeleton, Txt } from '@/components/ui';
import { colors } from '@/theme';

import { categoryTheme, type CategoryTheme } from './categoryTheme';

/**
 * The group's soft tint with a deeper wash bottom-right and faint accent circles: the backdrop
 * behind a group's picture. Plain views, so it always fills whatever size the well lays out to.
 */
export function TintWell({
  theme,
  style,
  children,
}: {
  theme: CategoryTheme;
  style?: object;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.well, { backgroundColor: theme.tint }, style]}>
      <View style={[styles.wash, { backgroundColor: theme.tint2 }]} />
      <View style={[styles.dotBig, { backgroundColor: theme.accent }]} />
      <View style={[styles.dotSmall, { backgroundColor: theme.accent }]} />
      {children}
    </View>
  );
}

/**
 * Product group tile (build spec §9.6 #54, ADR-0010 §4): the group's own tinted well with a
 * picture of a typical product, name, its series and product count. The "📄 PDF" tag shows
 * only when the group has a PDF catalogue.
 */
export function CategoryPdfTile({ category, onPress }: { category: CategoryPdf; onPress: () => void }) {
  const { t } = useTranslation('content');
  const theme = categoryTheme(category.id, category.kind);
  const sample = useMemo(() => categorySample(category.id, category.kind), [category.id, category.kind]);
  const series = category.series?.length ? category.series.join(' · ') : '';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={category.docId ? `${category.name}, ${t('catalogue.pdfTag')}` : category.name}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <TintWell theme={theme}>
        <ProductArt product={sample} size={94} />
        {category.docId ? (
          <View style={styles.pdfTag}>
            <Icon name="document" size={12} color={colors.red} strokeWidth={2.4} />
            <Txt s={10.5} w={800} c={colors.red}>
              {t('catalogue.pdfTag')}
            </Txt>
          </View>
        ) : null}
      </TintWell>
      <View style={styles.tileText}>
        <Txt s={16} w={800} lh={1.2} numberOfLines={2}>
          {category.name}
        </Txt>
        {series ? (
          <Txt s={12} c={colors.ink2} numberOfLines={1}>
            {series}
          </Txt>
        ) : null}
      </View>
      <View style={styles.tileFoot}>
        <View style={[styles.countPill, { backgroundColor: theme.tint }]}>
          <Txt s={12} w={800} c={theme.ink}>
            {category.productCount === 1
              ? t('categoryProducts.countOne', { count: 1 })
              : t('categoryProducts.countMany', { count: category.productCount })}
          </Txt>
        </View>
        <View style={[styles.go, { backgroundColor: theme.accent }]}>
          <Icon name="chevronRight" size={16} color={colors.white} strokeWidth={2.6} />
        </View>
      </View>
    </Pressable>
  );
}

export function CategoryPdfTileSkeleton() {
  return (
    <View style={styles.tile}>
      <Skeleton height={112} radius={14} />
      <View style={styles.tileText}>
        <Skeleton width="70%" height={18} radius={6} />
        <Skeleton width="55%" height={13} radius={6} />
      </View>
    </View>
  );
}

/** Tilted mini brochure cover on the CatalogueHeroCard. */
function MiniCover({
  kind,
  label,
  strip,
  style,
}: {
  kind: ProductKind;
  label: string;
  strip: string;
  style: object;
}) {
  return (
    <View style={[styles.mini, style]}>
      <View style={styles.miniStrip}>
        <Txt s={6.5} w={800} ls={0.1} c={colors.white} numberOfLines={1}>
          {strip}
        </Txt>
      </View>
      <View style={styles.miniBody}>
        <ProductIcon kind={kind} size={40} />
      </View>
      <Txt s={7} w={800} style={styles.miniLabel} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/**
 * "All Products Brochure" card: dark radial card, two tilted mini covers, title, meta lines and
 * a white "Tap to view" pill. `meta` is null while the catalogue document loads.
 */
export function CatalogueHeroCard({
  title,
  meta,
  onPress,
}: {
  title: string;
  meta: [string, string] | null;
  onPress: () => void;
}) {
  const { t } = useTranslation('content');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('catalogue.heroLabel')}
      style={({ pressed }) => [styles.hero, pressed && styles.pressed]}
    >
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <RadialGradient id="heroBg" cx="100%" cy="0%" rx="120%" ry="140%" fx="100%" fy="0%">
            <Stop offset="0" stopColor="#3A2A24" />
            <Stop offset="0.6" stopColor={colors.ink} />
            <Stop offset="1" stopColor={colors.ink} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroBg)" />
      </Svg>
      <MiniCover
        kind="fan"
        label={t('catalogue.coverFans')}
        strip={t('catalogue.coverStrip')}
        style={styles.miniBack}
      />
      <MiniCover
        kind="switch"
        label={t('catalogue.coverAll')}
        strip={t('catalogue.coverStrip')}
        style={styles.miniFront}
      />
      <View style={styles.heroText}>
        <Txt s={20} w={800} lh={1.15} c={colors.white}>
          {title}
        </Txt>
        {meta ? (
          <Txt s={12.5} lh={1.4} c={colors.white} style={styles.heroMeta}>
            {meta[0]}
            {'\n'}
            {meta[1]}
          </Txt>
        ) : (
          <View style={styles.heroMetaSkel}>
            <Skeleton width={150} height={12} radius={4} style={styles.darkSkel} />
            <Skeleton width={130} height={12} radius={4} style={styles.darkSkel} />
          </View>
        )}
        <View style={styles.viewPill}>
          <Icon name="eye" size={16} color={colors.ink} strokeWidth={2.4} />
          <Txt s={14} w={800}>
            {t('catalogue.tapToView')}
          </Txt>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.9 },
  tile: {
    flex: 1,
    gap: 8,
    padding: 10,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    boxShadow: '0 4px 12px rgba(28,27,26,0.05)',
  },
  well: {
    height: 112,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  wash: {
    position: 'absolute',
    right: -110,
    bottom: -170,
    width: 300,
    height: 300,
    borderRadius: 150,
  },
  dotBig: {
    position: 'absolute',
    right: -30,
    top: -40,
    width: 104,
    height: 104,
    borderRadius: 52,
    opacity: 0.1,
  },
  dotSmall: {
    position: 'absolute',
    left: -20,
    bottom: -26,
    width: 56,
    height: 56,
    borderRadius: 28,
    opacity: 0.07,
  },
  countPill: {
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 999,
  },
  go: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfTag: {
    position: 'absolute',
    left: 8,
    top: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: colors.white,
  },
  tileFoot: {
    marginTop: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  tileText: { minWidth: 0, gap: 2, paddingHorizontal: 2 },
  hero: {
    minHeight: 150,
    padding: 18,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: colors.ink,
    boxShadow: '0 10px 22px rgba(28,27,26,0.18)',
  },
  mini: {
    position: 'absolute',
    top: 18,
    width: 66,
    height: 90,
    borderRadius: 8,
    backgroundColor: colors.white,
    overflow: 'hidden',
    boxShadow: '0 8px 18px rgba(0,0,0,0.35)',
  },
  miniBack: { right: 66, zIndex: 1, transform: [{ rotate: '-12deg' }] },
  miniFront: { right: 8, zIndex: 2, transform: [{ rotate: '8deg' }] },
  miniStrip: { height: 20, backgroundColor: colors.red, justifyContent: 'center', paddingHorizontal: 6 },
  miniBody: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F6F2EC' },
  miniLabel: { paddingTop: 4, paddingHorizontal: 6, paddingBottom: 5 },
  heroText: { zIndex: 3, gap: 6, maxWidth: 180 },
  heroMeta: { opacity: 0.82 },
  heroMetaSkel: { gap: 6, paddingVertical: 2 },
  darkSkel: { backgroundColor: 'rgba(255,255,255,0.18)' },
  viewPill: {
    marginTop: 6,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: colors.white,
  },
});
