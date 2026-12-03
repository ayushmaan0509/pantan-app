import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { go } from '@/app/navigation/nav';
import {
  CategoryPdfTile,
  CategoryPdfTileSkeleton,
  CatalogueHeroCard,
} from '@/components/domain/content/CatalogueTiles';
import { ContentError, PausedCard } from '@/components/domain/content/ContentStates';
import { ddMon, sizeMb } from '@/components/domain/content/format';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Txt } from '@/components/ui';
import { useCategories, useDocument, useFeature } from '@/hooks/api';

/** Pairs for the 2-column grid. */
function rows<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += 2) out.push(items.slice(i, i + 2));
  return out;
}

/**
 * Products tab root (build spec §9.6 #54). The groups are few, so there's no search here:
 * searching happens inside a group (CategoryProducts), where the products are many.
 */
export function Catalogue() {
  const { t } = useTranslation('content');
  // The `catalogue` switch pauses the products and PDFs (ADR-0012 §4); then nothing is fetched.
  const on = useFeature('catalogue');
  if (!on) {
    return (
      <Screen inTabs header={<TopBar title={t('catalogue.title')} />} contentStyle={styles.content}>
        <PausedCard area="catalogue" />
      </Screen>
    );
  }
  return <CatalogueBody />;
}

function CatalogueBody() {
  const { t } = useTranslation('content');
  const categories = useCategories();
  const catalogue = useDocument('catalogue');

  const doc = catalogue.data;
  const heroTitle = doc ? doc.title.replace(' ', '\n') : t('catalogue.heroTitle');
  const heroMeta: [string, string] | null = doc
    ? [
        t('catalogue.heroMeta1', { count: categories.data?.length ?? 6, pages: doc.pages }),
        t('catalogue.heroMeta2', { date: ddMon(doc.updatedAt), size: sizeMb(doc.sizeMb) }),
      ]
    : null;

  return (
    <Screen
      inTabs
      header={<TopBar title={t('catalogue.title')} />}
      contentStyle={styles.content}
      refreshing={categories.isRefetching}
      onRefresh={() => {
        void categories.refetch();
        void catalogue.refetch();
      }}
    >
      <View style={styles.sectionHead}>
        <Txt s={18} w={800} accessibilityRole="header">
          {t('catalogue.categoryPdfs')}
        </Txt>
      </View>

      {categories.isPending ? (
        <View style={styles.grid}>
          {[0, 1, 2].map((r) => (
            <View key={r} style={styles.gridRow}>
              <CategoryPdfTileSkeleton />
              <CategoryPdfTileSkeleton />
            </View>
          ))}
        </View>
      ) : categories.isError ? (
        <ContentError error={categories.error} onRetry={() => void categories.refetch()} area="catalogue" />
      ) : (
        <View style={styles.grid}>
          {rows(categories.data).map((pair) => (
            <View key={pair[0].id} style={styles.gridRow}>
              {pair.map((c) => (
                <CategoryPdfTile
                  key={c.id}
                  category={c}
                  onPress={() => go('CategoryProducts', { category: c.id })}
                />
              ))}
              {pair.length === 1 ? <View style={styles.gridSpacer} /> : null}
            </View>
          ))}
        </View>
      )}

      <View style={styles.sectionHead}>
        <Txt s={18} w={800} accessibilityRole="header">
          {t('catalogue.allProducts')}
        </Txt>
      </View>
      <CatalogueHeroCard
        title={heroTitle}
        meta={heroMeta}
        onPress={() => go('PdfViewer', { id: 'catalogue' })}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 14, gap: 14 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 12 },
  gridSpacer: { flex: 1 },
});
