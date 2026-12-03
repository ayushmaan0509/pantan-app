import { StyleSheet, Text, View } from 'react-native';

import { color, font } from '../../theme/tokens';
import type { Brochure } from './mockCatalogue';
import { ProductArt } from './ProductArt';

export const PAGE_WIDTH = 330;
export const PAGE_HEIGHT = 466;

/**
 * One brochure page at its unscaled 330×466 size. Page 1 is the prototype's cover; later pages
 * are placeholder artwork. All of this is replaced by real PDF rendering once the ADR-0001
 * brochure-reader spike lands (see brochure.schema.json pageCount / screens.yaml BrochureViewer).
 */
export function BrochurePage({ brochure, page }: { brochure: Brochure; page: number }) {
  return (
    <View style={styles.shadow} accessibilityLabel={`Brochure page ${page}`}>
      <View style={styles.clip}>
        {page === 1 ? <CoverPage brochure={brochure} /> : <PlaceholderPage brochure={brochure} page={page} />}
      </View>
    </View>
  );
}

function CoverPage({ brochure }: { brochure: Brochure }) {
  const { cover } = brochure;
  return (
    <>
      <View style={[styles.coverBand, cover.tone === 'dark' && styles.coverBandDark]}>
        <Text style={styles.coverBrand}>Pantan</Text>
        <View style={styles.coverTitleBlock}>
          <Text style={styles.coverEyebrow}>PRODUCT RANGE 2026</Text>
          <Text style={styles.coverTitle}>{cover.heading}</Text>
        </View>
        <View style={styles.coverProduct}>
          <ProductArt category={cover.gallery[0]} size={96} />
        </View>
      </View>
      <View style={styles.coverBody}>
        <Text style={styles.featuresHeading}>Key features</Text>
        <View style={styles.features}>
          {cover.highlights.map((line) => (
            <Text key={line} style={styles.feature}>
              • {line}
            </Text>
          ))}
        </View>
        <View style={styles.gallery}>
          {cover.gallery.map((category, i) => (
            <View key={i} style={styles.galleryTile}>
              <ProductArt category={category} size={50} />
            </View>
          ))}
        </View>
      </View>
    </>
  );
}

function PlaceholderPage({ brochure, page }: { brochure: Brochure; page: number }) {
  const { gallery } = brochure.cover;
  return (
    <View style={styles.placeholder}>
      <View style={styles.placeholderTop}>
        <Text style={styles.placeholderBrand}>Pantan</Text>
        <Text style={styles.placeholderRange} numberOfLines={1}>
          {brochure.cover.heading}
        </Text>
      </View>
      <View style={styles.bars}>
        <View style={[styles.bar, styles.barTitle]} />
        <View style={[styles.bar, styles.barSubtitle]} />
      </View>
      <View style={styles.heroTile}>
        <ProductArt category={gallery[page % 3]} size={110} />
      </View>
      <View style={styles.tileRow}>
        <View style={styles.smallTile}>
          <ProductArt category={gallery[(page + 1) % 3]} size={64} />
        </View>
        <View style={styles.smallTile}>
          <ProductArt category={gallery[(page + 2) % 3]} size={64} />
        </View>
      </View>
      <View style={styles.lines}>
        <View style={[styles.line, { width: '100%' }]} />
        <View style={[styles.line, { width: '92%' }]} />
        <View style={[styles.line, { width: '70%' }]} />
      </View>
      <Text style={styles.pageNumber}>{page}</Text>
    </View>
  );
}

const PAGE_RADIUS = 6;
const SKELETON = color.surface.fillLight;

const styles = StyleSheet.create({
  shadow: {
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    borderRadius: PAGE_RADIUS,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
  },
  clip: {
    flex: 1,
    borderRadius: PAGE_RADIUS,
    overflow: 'hidden',
  },
  coverBand: {
    height: 150,
    padding: 18,
    justifyContent: 'space-between',
    backgroundColor: color.brand.primary,
  },
  coverBandDark: {
    backgroundColor: color.ink.primary,
  },
  coverBrand: {
    color: '#FFFFFF',
    fontSize: 15,
    letterSpacing: 0.3,
    fontFamily: font.family.extrabold,
  },
  coverTitleBlock: {
    gap: 2,
  },
  coverEyebrow: {
    color: '#FFFFFF',
    opacity: 0.9,
    fontSize: 11,
    letterSpacing: 1.32,
    fontFamily: font.family.bold,
  },
  coverTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    lineHeight: 26.4,
    fontFamily: font.family.extrabold,
  },
  coverProduct: {
    position: 'absolute',
    right: 12,
    bottom: -40,
    width: 110,
    height: 110,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 6px 18px rgba(0,0,0,0.18)',
  },
  coverBody: {
    paddingTop: 52,
    paddingHorizontal: 18,
    paddingBottom: 18,
    gap: 10,
  },
  featuresHeading: {
    color: color.ink.primary,
    fontSize: 13,
    fontFamily: font.family.extrabold,
  },
  features: {
    gap: 6,
  },
  feature: {
    color: '#3F3B37',
    fontSize: 12,
    lineHeight: 16.8,
    fontFamily: font.family.regular,
  },
  gallery: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  galleryTile: {
    flex: 1,
    height: 64,
    borderRadius: 8,
    backgroundColor: color.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    flex: 1,
    padding: 18,
    gap: 12,
  },
  placeholderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: color.surface.border,
  },
  placeholderBrand: {
    color: color.brand.primary,
    fontSize: 11,
    letterSpacing: 0.22,
    fontFamily: font.family.extrabold,
  },
  placeholderRange: {
    flexShrink: 1,
    color: color.ink.secondary,
    fontSize: 11,
    fontFamily: font.family.bold,
  },
  bars: {
    gap: 8,
  },
  bar: {
    borderRadius: 4,
  },
  barTitle: {
    width: '62%',
    height: 14,
    backgroundColor: color.surface.border,
  },
  barSubtitle: {
    width: '40%',
    height: 10,
    backgroundColor: SKELETON,
  },
  heroTile: {
    height: 150,
    borderRadius: 8,
    backgroundColor: color.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileRow: {
    flexDirection: 'row',
    gap: 8,
  },
  smallTile: {
    flex: 1,
    height: 90,
    borderRadius: 8,
    backgroundColor: color.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lines: {
    gap: 6,
  },
  line: {
    height: 8,
    borderRadius: 4,
    backgroundColor: SKELETON,
  },
  pageNumber: {
    marginTop: 'auto',
    alignSelf: 'center',
    color: color.ink.secondary,
    fontSize: 11,
    fontFamily: font.family.medium,
  },
});
