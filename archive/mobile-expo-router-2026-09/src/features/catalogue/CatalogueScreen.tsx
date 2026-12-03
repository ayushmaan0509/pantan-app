import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BackHeader } from '../../components/BackHeader';
import { ChevronRightIcon, DocumentIcon, SearchIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font } from '../../theme/tokens';
import {
  CATEGORIES,
  categoryLabel,
  countProducts,
  getProduct,
  POPULAR_PRODUCT_IDS,
  PRODUCTS,
  searchProducts,
  type Product,
  type ProductCategory,
} from './mockCatalogue';
import { keepUnitsTogether } from './format';
import { NotFoundState } from './NotFoundState';
import { ProductArt } from './ProductArt';

const POPULAR = POPULAR_PRODUCT_IDS.map(getProduct).filter((p): p is Product => p !== undefined);

const CATEGORY_ROWS = [CATEGORIES.slice(0, 2), CATEGORIES.slice(2, 4), CATEGORIES.slice(4, 6)];

/**
 * Catalogue (spec/ui/screens.yaml electrician.Catalogue). Fixes the prototype's known issue:
 * search and category tiles actually filter, and every product opens its own detail page.
 * While a search is active it replaces the browse sections (and ignores the category), so
 * results sit directly under the input instead of below the fold behind the keyboard.
 */
export function CatalogueScreen() {
  const router = useRouter();
  const inputRef = useRef<TextInput>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ProductCategory | null>(null);

  const searching = query.trim().length > 0;
  const products = useMemo(() => {
    if (searching) return searchProducts(query);
    if (category) return PRODUCTS.filter((p) => p.category === category);
    return POPULAR;
  }, [searching, query, category]);

  const heading = searching ? 'Search Results' : category ? categoryLabel(category) : 'Popular Products';

  const openProduct = (productId: string) =>
    router.push({ pathname: '/catalogue/[productId]', params: { productId } });

  return (
    <ScreenContainer edges={['top']}>
      <BackHeader title="Product Catalogue" />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <Pressable style={styles.search} onPress={() => inputRef.current?.focus()} accessible={false}>
          <SearchIcon size={22} color={color.ink.secondary} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Search switches, wires, fans…"
            placeholderTextColor={color.ink.secondary}
            accessibilityLabel="Search products"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            style={styles.input}
          />
        </Pressable>

        {!searching && (
          <>
            <View style={styles.sectionHeading}>
              <Text style={styles.h2} accessibilityRole="header">
                Categories
              </Text>
            </View>
            <View style={styles.grid}>
              {CATEGORY_ROWS.map((row) => (
                <View key={row[0].id} style={styles.gridRow}>
                  {row.map(({ id, label }) => {
                    const selected = category === id;
                    const count = countProducts(id);
                    const countLabel = `${count} ${count === 1 ? 'product' : 'products'}`;
                    return (
                      <Pressable
                        key={id}
                        accessibilityRole="button"
                        accessibilityLabel={`${label}, ${countLabel}`}
                        accessibilityState={{ selected }}
                        onPress={() => setCategory(selected ? null : id)}
                        style={({ pressed }) => [
                          styles.tile,
                          selected && styles.tileSelected,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={styles.tileArt}>
                          <ProductArt category={id} size={48} />
                        </View>
                        <View style={styles.tileText}>
                          {/* "Accessories" is wider than the half-width tile; shrink rather than break mid-word. */}
                          <Text
                            style={styles.tileLabel}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.8}
                          >
                            {label}
                          </Text>
                          <Text style={styles.tileCount}>{countLabel}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Product Brochures. Download PDFs for every range"
              onPress={() => router.push('/catalogue/brochures')}
              style={({ pressed }) => [styles.brochures, pressed && styles.pressed]}
            >
              <View style={styles.brochuresIcon}>
                <DocumentIcon size={24} color="#FFFFFF" />
              </View>
              <View style={styles.brochuresText}>
                <Text style={styles.brochuresTitle}>Product Brochures</Text>
                <Text style={styles.brochuresSubtitle}>Download PDFs for every range</Text>
              </View>
              <ChevronRightIcon size={22} color="#FFFFFF" />
            </Pressable>
          </>
        )}

        <View style={styles.sectionHeading}>
          <Text style={styles.h2} accessibilityRole="header">
            {heading}
          </Text>
          {!searching && category && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Show popular products"
              onPress={() => setCategory(null)}
              style={({ pressed }) => [styles.headingAction, pressed && styles.pressed]}
            >
              <Text style={styles.headingActionText}>Show all</Text>
            </Pressable>
          )}
        </View>

        {products.length === 0 ? (
          searching ? (
            <NotFoundState
              title="No products found"
              message={`Nothing matches “${query.trim()}”. Try a product name or code.`}
              actionLabel="Clear search"
              onAction={() => setQuery('')}
            />
          ) : (
            <NotFoundState
              title="No products found"
              message="There are no products in this category yet."
              actionLabel="Show all"
              onAction={() => setCategory(null)}
            />
          )
        ) : (
          products.map((product) => (
            <Pressable
              key={product.id}
              accessibilityRole="button"
              accessibilityLabel={`${product.name}, ${categoryLabel(product.category)}`}
              onPress={() => openProduct(product.id)}
              style={({ pressed }) => [styles.product, pressed && styles.pressed]}
            >
              <View style={styles.productArt}>
                <ProductArt category={product.category} size={54} />
              </View>
              <View style={styles.productText}>
                <Text style={styles.productCategory}>{categoryLabel(product.category)}</Text>
                <Text style={styles.productName}>{keepUnitsTogether(product.name)}</Text>
              </View>
              <ChevronRightIcon size={22} color={color.ink.secondary} />
            </Pressable>
          ))
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 12,
  },
  search: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.fillMedium,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    padding: 0,
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.regular,
  },
  sectionHeading: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  h2: {
    color: color.ink.primary,
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  headingAction: {
    minHeight: 44,
    marginVertical: -6,
    paddingLeft: 12,
    justifyContent: 'center',
  },
  headingActionText: {
    color: color.brand.primary,
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  grid: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  // Inset ring doubles the border without changing the tile's size.
  tileSelected: {
    borderColor: color.ink.primary,
    boxShadow: `inset 0 0 0 1px ${color.ink.primary}`,
  },
  tileArt: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: {
    flex: 1,
    gap: 2,
  },
  tileLabel: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  tileCount: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
  brochures: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 18,
    backgroundColor: color.ink.primary,
  },
  brochuresIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brochuresText: {
    flex: 1,
    gap: 2,
  },
  brochuresTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  brochuresSubtitle: {
    color: '#D8D2CB',
    fontSize: 14,
    fontFamily: font.family.regular,
  },
  product: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  productArt: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: color.surface.fillLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productText: {
    flex: 1,
    gap: 3,
  },
  productCategory: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.bold,
  },
  productName: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.7,
  },
});
