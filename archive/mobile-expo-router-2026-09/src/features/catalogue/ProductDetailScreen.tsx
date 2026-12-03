import { useRouter } from 'expo-router';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackHeader } from '../../components/BackHeader';
import { BrochureIcon, ChevronRightIcon, PointsIcon, ShareIcon } from '../../components/icons';
import { ScreenContainer } from '../../components/ScreenContainer';
import { color, font } from '../../theme/tokens';
import { categoryLabel, getBrochure, getProduct, specLabel } from './mockCatalogue';
import { keepUnitsTogether } from './format';
import { NotFoundState } from './NotFoundState';
import { ProductArt } from './ProductArt';

function pairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

/**
 * Product Details (spec/ui/screens.yaml electrician.ProductDetail) — parameterised by productId
 * instead of the prototype's single hard-coded product.
 */
export function ProductDetailScreen({ productId }: { productId: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const product = getProduct(productId);
  const brochure = product?.brochureId ? getBrochure(product.brochureId) : undefined;

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/catalogue'));

  if (!product) {
    return (
      <ScreenContainer>
        <BackHeader title="Product Details" onBack={goBack} />
        <View style={styles.notFound}>
          <NotFoundState
            title="Product not found"
            message="This product isn’t in the catalogue any more."
            actionLabel="Back to catalogue"
            onAction={goBack}
          />
        </View>
      </ScreenContainer>
    );
  }

  const openBrochure = () => {
    if (!brochure) return;
    router.push({
      pathname: '/catalogue/brochures/[brochureId]',
      params: { brochureId: brochure.id },
    });
  };

  const share = () => {
    Share.share({ message: `${product.name}\nProduct code: ${product.qrCodePrefix}` }).catch(() => {});
  };

  return (
    // Bottom inset is owned by the white action bar so its background reaches the screen edge.
    <ScreenContainer edges={brochure ? ['top', 'left', 'right'] : undefined}>
      <BackHeader
        title="Product Details"
        onBack={goBack}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share product"
            onPress={share}
            style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          >
            <ShareIcon size={24} color={color.ink.primary} />
          </Pressable>
        }
      />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <ProductArt category={product.category} size={180} />
          <View style={styles.dots} importantForAccessibility="no-hide-descendants">
            <View style={[styles.dot, styles.dotActive]} />
            <View style={styles.dot} />
            <View style={styles.dot} />
          </View>
        </View>

        <View style={styles.intro}>
          <Text style={styles.categoryChip}>{categoryLabel(product.category)}</Text>
          <Text style={styles.title} accessibilityRole="header">
            {keepUnitsTogether(product.name)}
          </Text>
          {product.rewardEligible && (
            <View style={styles.rewardPill}>
              <PointsIcon size={16} color={color.semantic.warning.border} strokeWidth={2.4} />
              <Text style={styles.rewardText}>Earn reward points on this product</Text>
            </View>
          )}
        </View>

        <Text style={styles.description}>{product.description}</Text>

        <View style={styles.sectionHeading}>
          <Text style={styles.h2} accessibilityRole="header">
            Specifications
          </Text>
        </View>
        <View style={styles.specGrid}>
          {pairs(Object.entries(product.specifications)).map((row) => (
            <View key={row[0][0]} style={styles.specRow}>
              {row.map(([key, value]) => (
                <View key={key} style={styles.specCell}>
                  <Text style={styles.specLabel}>{specLabel(key)}</Text>
                  <Text style={styles.specValue}>{value}</Text>
                </View>
              ))}
              {row.length === 1 && <View style={styles.specSpacer} />}
            </View>
          ))}
        </View>

        {brochure && (
          <>
            <View style={styles.sectionHeading}>
              <Text style={styles.h2} accessibilityRole="header">
                Brochure
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${brochure.title}, PDF, ${brochure.pageCount} pages`}
              onPress={openBrochure}
              style={({ pressed }) => [styles.brochureCard, pressed && styles.pressed]}
            >
              <View style={styles.brochureIcon}>
                <BrochureIcon size={24} color={color.brand.primary} />
              </View>
              <View style={styles.brochureText}>
                <Text style={styles.brochureTitle}>{brochure.title}</Text>
                <Text style={styles.brochureMeta}>PDF · {brochure.pageCount} pages</Text>
              </View>
              <ChevronRightIcon size={22} color={color.ink.secondary} />
            </Pressable>
          </>
        )}
      </ScrollView>

      {brochure && (
        <View style={[styles.actionBar, { paddingBottom: Math.max(22, insets.bottom) }]}>
          <Pressable
            accessibilityRole="button"
            onPress={openBrochure}
            style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
          >
            <BrochureIcon size={22} color="#FFFFFF" />
            <Text style={styles.ctaText}>View Brochure</Text>
          </Pressable>
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  notFound: {
    paddingTop: 8,
    paddingHorizontal: 20,
  },
  headerButton: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingTop: 8,
    paddingHorizontal: 20,
    paddingBottom: 24,
    gap: 14,
  },
  hero: {
    height: 250,
    borderRadius: 24,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  dots: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    backgroundColor: color.surface.fillMuted,
  },
  dotActive: {
    width: 18,
    backgroundColor: color.ink.primary,
  },
  intro: {
    gap: 8,
  },
  categoryChip: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: color.surface.fillLight,
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.bold,
  },
  title: {
    color: color.ink.primary,
    fontSize: 24,
    lineHeight: 28.8,
    fontFamily: font.family.extrabold,
  },
  rewardPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: color.semantic.warning.background,
  },
  rewardText: {
    color: color.semantic.warning.text,
    fontSize: 14,
    fontFamily: font.family.extrabold,
  },
  description: {
    color: '#3F3B37',
    fontSize: 16,
    lineHeight: 25.6,
    fontFamily: font.family.regular,
  },
  sectionHeading: {
    minHeight: 32,
    justifyContent: 'center',
  },
  h2: {
    color: color.ink.primary,
    fontSize: 18,
    fontFamily: font.family.extrabold,
  },
  specGrid: {
    gap: 8,
  },
  specRow: {
    flexDirection: 'row',
    gap: 8,
  },
  specSpacer: {
    flex: 1,
  },
  specCell: {
    flex: 1,
    padding: 12,
    borderRadius: 14,
    backgroundColor: color.surface.background,
    gap: 3,
  },
  specLabel: {
    color: color.ink.secondary,
    fontSize: 13,
    fontFamily: font.family.regular,
  },
  specValue: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  brochureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 18,
    backgroundColor: color.surface.card,
    borderWidth: 1,
    borderColor: color.surface.border,
  },
  brochureIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: color.brand.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brochureText: {
    flex: 1,
    gap: 2,
  },
  brochureTitle: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  brochureMeta: {
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
  },
  actionBar: {
    paddingTop: 14,
    paddingHorizontal: 20,
    backgroundColor: color.surface.card,
    borderTopWidth: 1,
    borderTopColor: color.surface.border,
    gap: 10,
  },
  cta: {
    height: 56,
    borderRadius: 16,
    backgroundColor: color.brand.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  ctaPressed: {
    opacity: 0.85,
  },
  ctaText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontFamily: font.family.bold,
  },
  pressed: {
    opacity: 0.7,
  },
});
