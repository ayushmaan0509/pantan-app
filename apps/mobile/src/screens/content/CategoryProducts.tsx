import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { memo, useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import type { Product } from '@/api';
import { go } from '@/app/navigation/nav';
import type { AppParamList } from '@/app/navigation/routes';
import { TintWell } from '@/components/domain/content/CatalogueTiles';
import { categoryTheme, type CategoryTheme } from '@/components/domain/content/categoryTheme';
import { ContentError, GoneCard, PausedCard } from '@/components/domain/content/ContentStates';
import {
  openUploadedPdf,
  progressLabel,
  uploadedPdf,
  useUploadedPdf,
} from '@/components/domain/content/pdfFiles';
import { bySeries, filterProducts } from '@/components/domain/content/productSearch';
import { Icon } from '@/components/icons';
import { categorySample, ProductArt, seriesSwatch } from '@/components/illustrations';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Skeleton, Txt } from '@/components/ui';
import { useCategories, useFeature, useProducts } from '@/hooks/api';
import { colors, fontFamily } from '@/theme';
import { plural } from '@/utils/format';

type Props = NativeStackScreenProps<AppParamList, 'CategoryProducts'>;

/** One product: picture, name, model-number chip, series and what a scan earns. */
const ProductRow = memo(function ProductRow({
  product: p,
  theme,
}: {
  product: Product;
  theme: CategoryTheme;
}) {
  const { t } = useTranslation('content');
  return (
    <Pressable
      onPress={() => go('ProductDetail', { id: p.id })}
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${p.id}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.image, { backgroundColor: theme.tint }]}>
        <ProductArt product={p} size={64} />
      </View>
      <View style={styles.text}>
        <Txt s={15.5} w={700} lh={1.25} numberOfLines={2}>
          {p.name}
        </Txt>
        <View style={styles.meta}>
          <View style={styles.modelChip}>
            <Txt s={11.5} w={800} c={colors.ink2}>
              {p.id}
            </Txt>
          </View>
          {p.series ? (
            <Txt s={12.5} c={colors.ink2} numberOfLines={1} style={styles.flexShrink}>
              {p.series}
            </Txt>
          ) : null}
        </View>
        {p.earnsPoints ? (
          <View style={styles.earns}>
            <Icon name="star" size={12} color={colors.amberStar} strokeWidth={2.4} />
            <Txt s={12} w={800} c={colors.amberText}>
              {p.points > 0
                ? t('categoryProducts.pointsPerScan', { points: p.points })
                : t('categoryProducts.earnsPoints')}
            </Txt>
          </View>
        ) : null}
      </View>
      <Icon name="chevronRight" size={20} color={colors.ink2} />
    </Pressable>
  );
});

/**
 * Products in one group, sectioned by series (build spec §9.6 #56, ADR-0010 §4). Reached from
 * the Products tab's group tiles and ProductDetail's category chip. The search and series chips
 * filter the products already loaded; no extra API calls.
 */
export function CategoryProducts(props: Props) {
  const { t } = useTranslation('content');
  // The `catalogue` switch pauses the products and PDFs (ADR-0012 §4); then nothing is fetched.
  const on = useFeature('catalogue');
  if (!on) {
    return (
      <Screen inTabs header={<TopBar title={t('catalogue.title')} />}>
        <PausedCard area="catalogue" />
      </Screen>
    );
  }
  return <CategoryProductsBody {...props} />;
}

function CategoryProductsBody({ route }: Props) {
  const { t } = useTranslation('content');
  const { category } = route.params;
  const products = useProducts(category);
  const categories = useCategories();
  const cat = categories.data?.find((c) => c.id === category);
  // A hidden or deleted group (a stale banner or link): the server lists no such group and
  // returns no products for it (ADR-0012 §3).
  const gone =
    categories.isSuccess && !cat && products.isSuccess && products.data.length === 0;

  // "View PDF Catalogue": Pantan's uploaded PDF downloads once and opens in the phone's PDF
  // app; without an upload, the in-app viewer shows the sample as before.
  const upload = uploadedPdf(cat?.docId, cat);
  const pdf = useUploadedPdf(upload);
  const [opening, setOpening] = useState(false);
  const viewPdf = async () => {
    if (!cat?.docId) return;
    if (!upload) return go('PdfViewer', { id: cat.docId });
    if (opening) return;
    setOpening(true);
    try {
      await openUploadedPdf(upload, cat.name);
    } finally {
      setOpening(false);
    }
  };
  const title = cat?.name ?? products.data?.[0]?.categoryName ?? '';
  const count = cat?.productCount ?? products.data?.length;
  const kind = cat?.kind ?? products.data?.[0]?.kind ?? 'acc';
  const theme = categoryTheme(category, kind);
  const sample = categorySample(category, kind);

  const [query, setQuery] = useState('');
  const [series, setSeries] = useState<string | null>(null);
  const q = useDeferredValue(query);
  const searching = q.trim().length > 0;

  const matched = useMemo(() => filterProducts(products.data ?? [], q), [products.data, q]);
  const allSeries = useMemo(
    () => bySeries(products.data ?? []).flatMap(([s]) => (s ? [s] : [])),
    [products.data],
  );
  const perSeries = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of matched) if (p.series) m.set(p.series, (m.get(p.series) ?? 0) + 1);
    return m;
  }, [matched]);
  const shown = series ? matched.filter((p) => p.series === series) : matched;
  const sections = bySeries(shown);

  const hint = t(`categoryProducts.hints.${category}`, { defaultValue: '' });
  const placeholder = !title
    ? t('categoryProducts.searchPlaceholderShort', { examples: hint || 'P-101' })
    : hint
      ? title.length <= 16
        ? t('categoryProducts.searchPlaceholder', { category: title, examples: hint })
        : t('categoryProducts.searchPlaceholderShort', { examples: hint })
      : t('categoryProducts.searchPlaceholderPlain', { category: title });
  const clear = () => {
    setQuery('');
    setSeries(null);
  };

  if (gone) {
    return (
      <Screen inTabs header={<TopBar title={t('catalogue.title')} />}>
        <GoneCard what="group" />
      </Screen>
    );
  }

  return (
    <Screen
      inTabs
      header={<TopBar title={title} />}
      contentStyle={styles.content}
      refreshing={products.isRefetching}
      onRefresh={() => void products.refetch()}
    >
      <TintWell theme={theme} style={styles.hero}>
        <View style={styles.heroText}>
          {count !== undefined ? (
            <Txt s={20} w={800} c={theme.ink}>
              {plural(
                count,
                t('categoryProducts.countOne', { count }),
                t('categoryProducts.countMany', { count }),
              )}
            </Txt>
          ) : (
            <Skeleton width={110} height={20} radius={6} />
          )}
          {allSeries.length > 1 ? (
            <Txt s={13} c={colors.ink2}>
              {t('categoryProducts.seriesCount', { count: allSeries.length })}
            </Txt>
          ) : null}
          {cat?.docId ? (
            <Pressable
              onPress={() => void viewPdf()}
              disabled={opening || pdf.downloading}
              accessibilityRole="button"
              accessibilityState={{ busy: opening || pdf.downloading }}
              style={({ pressed }) => [styles.pdfPill, pressed && styles.pressed]}
            >
              {pdf.downloading || opening ? (
                <ActivityIndicator size="small" color={colors.red} />
              ) : (
                <Icon name="document" size={15} color={colors.red} strokeWidth={2.4} />
              )}
              <Txt s={13} w={800} accessibilityLiveRegion="polite">
                {pdf.downloading ? progressLabel(pdf.progress) : t('categoryProducts.viewPdf')}
              </Txt>
            </Pressable>
          ) : null}
        </View>
        <ProductArt product={sample} size={100} />
      </TintWell>

      <View style={[styles.search, query ? { borderColor: theme.accent } : null]} accessibilityRole="search">
        <Icon name="search" size={22} color={query ? theme.accent : colors.ink2} />
        <TextInput
          allowFontScaling={false}
          value={query}
          onChangeText={setQuery}
          placeholder={placeholder}
          placeholderTextColor={colors.placeholder}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          style={styles.input}
          accessibilityLabel={t('categoryProducts.searchLabel', { category: title })}
        />
        {query ? (
          <Pressable
            onPress={() => setQuery('')}
            style={styles.clearX}
            accessibilityRole="button"
            accessibilityLabel={t('categoryProducts.clearSearch')}
          >
            <Icon name="close" size={18} color={colors.ink} strokeWidth={2.4} />
          </Pressable>
        ) : null}
      </View>

      {allSeries.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.chipsScroll}
          contentContainerStyle={styles.chips}
        >
          {[null, ...allSeries].map((s) => {
            const on = s === series;
            const n = s ? (perSeries.get(s) ?? 0) : matched.length;
            const swatch = s ? seriesSwatch(s) : null;
            return (
              <Pressable
                key={s ?? '*'}
                onPress={() => setSeries(on ? null : s)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[
                  styles.chip,
                  on ? { backgroundColor: theme.accent, borderColor: theme.accent } : null,
                  !on && n === 0 ? styles.chipEmpty : null,
                ]}
              >
                {swatch ? <View style={[styles.swatch, { backgroundColor: swatch }]} /> : null}
                <Txt s={13.5} w={700} c={on ? colors.white : colors.ink}>
                  {s ?? t('categoryProducts.all')}
                </Txt>
                <Txt s={12} w={800} c={on ? colors.white : theme.ink} style={on ? styles.chipCountOn : null}>
                  {n}
                </Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {products.isPending ? (
        Array.from({ length: 5 }, (_, i) => (
          <View key={i} style={styles.row}>
            <Skeleton width={72} height={72} radius={14} />
            <View style={styles.text}>
              <Skeleton width="80%" height={16} radius={5} />
              <Skeleton width="45%" height={13} radius={5} />
              <Skeleton width={96} height={20} radius={10} />
            </View>
          </View>
        ))
      ) : products.isError ? (
        <ContentError
          error={products.error}
          onRetry={() => void products.refetch()}
          area="catalogue"
          gone="group"
        />
      ) : shown.length === 0 && (searching || series) ? (
        <View style={styles.none}>
          <Icon name="search" size={26} color={colors.ink2} />
          <Txt s={15} w={700} align="center" accessibilityLiveRegion="polite">
            {t('categoryProducts.noneTitle', { q: query.trim() })}
          </Txt>
          <Txt s={13} c={colors.ink2} align="center">
            {t('categoryProducts.noneBody')}
          </Txt>
          <Pressable
            onPress={clear}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.clearBtn,
              { backgroundColor: theme.accent },
              pressed && styles.pressed,
            ]}
          >
            <Icon name="close" size={16} color={colors.white} strokeWidth={2.4} />
            <Txt s={14} w={800} c={colors.white}>
              {t('categoryProducts.clearSearch')}
            </Txt>
          </Pressable>
        </View>
      ) : (
        <>
          {searching ? (
            <Txt s={13} w={700} c={colors.ink2} accessibilityLiveRegion="polite">
              {plural(
                shown.length,
                t('categoryProducts.matchesOne', { count: shown.length }),
                t('categoryProducts.matchesMany', { count: shown.length }),
              )}
            </Txt>
          ) : null}
          {sections.map(([s, items]) => (
            <View key={s ?? '-'} style={styles.section}>
              {s ? (
                <View style={styles.seriesHead}>
                  <View style={[styles.seriesBar, { backgroundColor: seriesSwatch(s) ?? theme.accent }]} />
                  <Txt
                    s={13.5}
                    w={800}
                    ls={0.04}
                    c={colors.ink}
                    accessibilityRole="header"
                    style={styles.flexShrink}
                  >
                    {s.toUpperCase()}
                  </Txt>
                  <Txt s={12.5} w={700} c={colors.ink2}>
                    {items.length}
                  </Txt>
                </View>
              ) : null}
              {items.map((p) => (
                <ProductRow key={p.id} product={p} theme={theme} />
              ))}
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 14, gap: 12 },
  pressed: { opacity: 0.9 },
  flexShrink: { flexShrink: 1 },
  hero: {
    height: undefined,
    minHeight: 124,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: 18,
    paddingRight: 10,
    paddingVertical: 14,
    borderRadius: 20,
  },
  heroText: { flex: 1, minWidth: 0, gap: 4, alignItems: 'flex-start' },
  pdfPill: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: colors.white,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 52,
    paddingLeft: 16,
    paddingRight: 8,
    borderRadius: 16,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    padding: 0,
    fontSize: 15.5,
    fontFamily: fontFamily[600],
    color: colors.ink,
    includeFontPadding: false,
  },
  clearX: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.mute,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsScroll: { marginHorizontal: -20, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  chipEmpty: { opacity: 0.45 },
  chipCountOn: { opacity: 0.85 },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.15)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  image: {
    width: 72,
    height: 72,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0, gap: 5 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  modelChip: {
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: colors.mute,
  },
  section: { gap: 10 },
  seriesHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  seriesBar: { width: 4, height: 16, borderRadius: 2, borderWidth: 0.5, borderColor: 'rgba(0,0,0,0.15)' },
  earns: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: colors.amberTint,
  },
  none: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 22,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.pointsBorder,
  },
  clearBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
  },
});
