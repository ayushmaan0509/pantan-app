import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { ArrowRightIcon } from '../../components/icons';
import { color, font, radius } from '../../theme/tokens';
import type { HomeSlide, HomeSlideVariant } from './mockHomeData';
import { SlideArt } from './SlideArt';

const AUTO_ADVANCE_MS = 4500;
const SCREEN_GUTTER = 20;

type SlideTheme = {
  background: string;
  borderColor?: string;
  text: string;
  tagBackground: string;
  tagText: string;
  body: string;
  ctaBackground: string;
  ctaText: string;
  decorativeCircle?: string;
};

const THEMES: Record<HomeSlideVariant, SlideTheme> = {
  scan: {
    background: color.brand.primary,
    text: '#FFFFFF',
    tagBackground: 'rgba(255,255,255,0.18)',
    tagText: '#FFFFFF',
    body: 'rgba(255,255,255,0.94)',
    ctaBackground: '#FFFFFF',
    ctaText: color.brand.primary,
    decorativeCircle: 'rgba(255,255,255,0.08)',
  },
  points: {
    background: color.semantic.warning.background,
    borderColor: '#F3DFB8',
    text: color.ink.primary,
    tagBackground: '#F6E3BD',
    tagText: color.semantic.warning.text,
    body: '#5A4A33',
    ctaBackground: color.ink.primary,
    ctaText: '#FFFFFF',
  },
  products: {
    background: '#24211F',
    text: '#FFFFFF',
    tagBackground: 'rgba(255,255,255,0.12)',
    tagText: '#FFFFFF',
    body: '#D8D2CB',
    ctaBackground: '#FFFFFF',
    ctaText: color.ink.primary,
  },
};

function Slide({ slide, width }: { slide: HomeSlide; width: number }) {
  const router = useRouter();
  const theme = THEMES[slide.variant];

  return (
    <View
      style={[
        styles.slide,
        { width, backgroundColor: theme.background },
        theme.borderColor != null && { borderWidth: 1, borderColor: theme.borderColor },
      ]}
    >
      {theme.decorativeCircle != null && (
        <View style={[styles.decorativeCircle, { backgroundColor: theme.decorativeCircle }]} />
      )}
      <View style={styles.copy}>
        <View style={[styles.tag, { backgroundColor: theme.tagBackground }]}>
          <Text style={[styles.tagText, { color: theme.tagText }]}>{slide.tag}</Text>
        </View>
        {/* Line caps keep the CTA inside the fixed-height card whatever promotion copy is entered. */}
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>
          {slide.title}
        </Text>
        <Text style={[styles.body, { color: theme.body }]} numberOfLines={2}>
          {slide.body}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(slide.ctaTarget)}
          style={({ pressed }) => [
            styles.cta,
            { backgroundColor: theme.ctaBackground },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.ctaText, { color: theme.ctaText }]}>{slide.ctaLabel}</Text>
          <ArrowRightIcon size={18} color={theme.ctaText} strokeWidth={2.4} />
        </Pressable>
      </View>
      <SlideArt variant={slide.variant} />
    </View>
  );
}

function Dot({ active, onPress, label }: { active: boolean; onPress: () => void; label: string }) {
  const [progress] = useState(() => new Animated.Value(active ? 1 : 0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: active ? 1 : 0,
      duration: 200,
      useNativeDriver: false,
    }).start();
  }, [active, progress]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.dotTouch}
    >
      <Animated.View
        style={[
          styles.dot,
          {
            width: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 22] }),
            backgroundColor: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [color.surface.fillMuted, color.brand.primary],
            }),
          },
        ]}
      />
    </Pressable>
  );
}

export function HomeCarousel({ slides }: { slides: HomeSlide[] }) {
  const { width: windowWidth } = useWindowDimensions();
  const slideWidth = windowWidth - SCREEN_GUTTER * 2;
  const scrollRef = useRef<ScrollView>(null);
  const [index, setIndex] = useState(0);

  const goTo = (next: number) => {
    scrollRef.current?.scrollTo({ x: next * slideWidth, animated: true });
    setIndex(next);
  };

  // Restarting on every index change means a manual swipe or dot tap resets the timer too.
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = setTimeout(() => {
      const next = (index + 1) % slides.length;
      scrollRef.current?.scrollTo({ x: next * slideWidth, animated: true });
      setIndex(next);
    }, AUTO_ADVANCE_MS);
    return () => clearTimeout(timer);
  }, [index, slides.length, slideWidth]);

  const onMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / slideWidth);
    if (next !== index) setIndex(next);
  };

  return (
    <View style={styles.section}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumScrollEnd}
        style={[styles.scroller, { width: slideWidth }]}
      >
        {slides.map((slide) => (
          <Slide key={slide.id} slide={slide} width={slideWidth} />
        ))}
      </ScrollView>
      <View style={styles.dots}>
        {slides.map((slide, i) => (
          <Dot
            key={slide.id}
            active={i === index}
            onPress={() => goTo(i)}
            label={`Show slide ${i + 1} of ${slides.length}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  scroller: {
    borderRadius: radius.xxl,
  },
  slide: {
    height: 216,
    borderRadius: radius.xxl,
    padding: 22,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 14,
  },
  decorativeCircle: {
    position: 'absolute',
    right: -50,
    top: -50,
    width: 220,
    height: 220,
    borderRadius: 110,
  },
  copy: {
    flex: 1,
    gap: 8,
  },
  tag: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 11,
    fontFamily: font.family.extrabold,
    letterSpacing: 1.1,
  },
  title: {
    fontSize: 23,
    lineHeight: 26,
    letterSpacing: -0.23,
    fontFamily: font.family.extrabold,
  },
  body: {
    fontSize: 14,
    lineHeight: 19.6,
    fontFamily: font.family.regular,
  },
  cta: {
    marginTop: 'auto',
    alignSelf: 'flex-start',
    height: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ctaText: {
    fontSize: 15,
    fontFamily: font.family.extrabold,
  },
  pressed: {
    opacity: 0.85,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  dotTouch: {
    width: 34,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
});
