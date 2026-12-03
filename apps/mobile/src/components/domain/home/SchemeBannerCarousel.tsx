import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { isPictureBanner, type HomeBanner } from '@/api';
import { openLink } from '@/app/navigation/nav';
import { isFeatureOff } from '@/components/domain/content/ContentStates';
import { ErrorCard, Skeleton } from '@/components/ui';
import { useFeature, useHomeBanners } from '@/hooks/api';
import { colors } from '@/theme';
import { endsIn } from '@/utils/format';

import { BannerCard, BannerRightPill } from './BannerCard';
import { PictureBannerCard } from './PictureBannerCard';
import { useNow } from './primitives';

const AUTO_MS = 4500;
/** Each slide's side padding: the pager is full-bleed, the card sits 20 in from each edge. */
const PAGE_PAD = 20;
/** Room under each slide for the card's red glow (0 14px 28px), which the pager would clip. */
const SHADOW_PAD = 28;
/** The HTML's 6 dp gap between the card and the dots. */
const DOTS_GAP = 6;

/**
 * Home scheme banners (BS §8): slides from `useHomeBanners`, designed cards and Pantan's
 * uploaded picture banners (ADR-0012 §1) in the server's order, auto-advance every 4.5 s (paused
 * while touched), swipeable, tappable dots (active 22×8 red pill, others 8×8 #CFC8C0).
 * The pager runs full-bleed (−20 margins) so the card shadow isn't clipped at the sides.
 */
export function SchemeBannerCarousel() {
  // The `offers` switch hides the Home banners (ADR-0012 §4); then nothing is fetched.
  return useFeature('offers') ? <BannersQuery /> : null;
}

function BannersQuery() {
  const q = useHomeBanners();
  if (q.isPending) return <BannerSkeleton />;
  // Switched off since the flags were last read: hide quietly, like the switch does.
  if (q.isError && isFeatureOff(q.error)) return null;
  if (q.isError || !q.data) return <ErrorCard error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.length === 0) return null;
  return <Carousel banners={q.data} loadedAt={q.dataUpdatedAt} />;
}

function Carousel({ banners, loadedAt }: { banners: HomeBanner[]; loadedAt: number }) {
  const { t } = useTranslation('home');
  const slides = useMemo(() => [...banners].sort((a, b) => a.order - b.order), [banners]);
  const n = slides.length;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const { width: windowW } = useWindowDimensions();
  const [measuredW, setPageW] = useState(0);
  // Full-bleed, so the window width is the right first guess before layout.
  const pageW = measuredW || windowW;
  const [index, setIndex] = useState(0);
  const [touching, setTouching] = useState(false);
  const clock = useNow(60_000);

  const goTo = (i: number, animated = true) => {
    setIndex(i);
    scroller.current?.scrollTo({ x: i * pageW, animated });
  };

  // Restart the 4.5 s timer whenever the slide changes, and hold it while a finger is down.
  useEffect(() => {
    if (touching || n < 2 || pageW === 0) return;
    const id = setTimeout(() => {
      const next = (index + 1) % n;
      setIndex(next);
      scroller.current?.scrollTo({ x: next * pageW, animated: true });
    }, AUTO_MS);
    return () => clearTimeout(id);
  }, [index, touching, n, pageW]);

  const onLayout = (e: LayoutChangeEvent) => setPageW(Math.round(e.nativeEvent.layout.width));
  const settle = (x: number) => {
    if (pageW > 0) setIndex(Math.max(0, Math.min(n - 1, Math.round(x / pageW))));
    setTouching(false);
  };

  return (
    <View>
      <View style={styles.bleed} onLayout={onLayout}>
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={n > 1}
          onTouchStart={() => setTouching(true)}
          onTouchEnd={() => setTouching(false)}
          onTouchCancel={() => setTouching(false)}
          onScrollBeginDrag={() => setTouching(true)}
          onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}
        >
          {slides.map((b) => (
            <View key={b.id} style={[styles.page, { width: pageW }]}>
              {isPictureBanner(b) ? (
                <PictureBannerCard banner={b} width={pageW - PAGE_PAD * 2} loadedAt={loadedAt} />
              ) : (
                <BannerCard
                  pill={b.pill}
                  right={<BannerRightPill label={b.endsAt ? endsIn(b.endsAt, clock) : (b.rightPillText ?? '')} />}
                  eyebrow={b.eyebrow}
                  title={b.title}
                  subtitle={b.subtitle}
                  coinBig={b.coinBig}
                  coinSmall={b.coinSmall}
                  ctaLabel={b.cta.label}
                  onCta={() => openLink(b.cta.link)}
                />
              )}
            </View>
          ))}
        </ScrollView>
      </View>
      {n > 1 ? (
        <View style={styles.dots}>
          {slides.map((b, i) => (
            <Pressable
              key={b.id}
              onPress={() => goTo(i)}
              hitSlop={{ top: 8, bottom: 8 }}
              accessibilityRole="button"
              accessibilityLabel={t('banner.show', { n: i + 1 })}
              accessibilityState={{ selected: i === index }}
              style={styles.dotBtn}
            >
              <View style={i === index ? styles.dotOn : styles.dotOff} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Banner-shaped placeholder plus the dot row. */
export function BannerSkeleton() {
  return (
    <View style={styles.skeleton}>
      <Skeleton height={258} radius={24} />
      <View style={styles.skelDots}>
        <Skeleton width={22} height={8} radius={4} />
        <Skeleton width={8} height={8} radius={4} />
        <Skeleton width={8} height={8} radius={4} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -PAGE_PAD, marginBottom: DOTS_GAP - SHADOW_PAD },
  page: { paddingHorizontal: PAGE_PAD, paddingBottom: SHADOW_PAD },
  dots: { flexDirection: 'row', justifyContent: 'center' },
  dotBtn: { width: 34, height: 28, alignItems: 'center', justifyContent: 'center' },
  dotOn: { width: 22, height: 8, borderRadius: 99, backgroundColor: colors.red },
  dotOff: { width: 8, height: 8, borderRadius: 99, backgroundColor: colors.dotInactive },
  skeleton: { gap: 16 },
  skelDots: { flexDirection: 'row', justifyContent: 'center', gap: 18, height: 12, alignItems: 'center' },
});
