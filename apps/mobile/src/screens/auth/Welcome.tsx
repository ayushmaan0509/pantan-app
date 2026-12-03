import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg';

import { go } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { Illustration, type IllustrationName } from '@/components/illustrations';
import { Txt } from '@/components/ui';
import { MIN_REDEEM_ELECTRICIAN } from '@/config/app';
import { usePrefs } from '@/store/prefs';
import { colors } from '@/theme';

import { LogoTile } from './shared';
import { WELCOME_SCENE2_OVERLAY } from './welcomeScene2Overlay';

const AUTO_MS = 3500;
const SCENE_W = 390;
const SCENE_H = 600;

type Slide = { scene: IllustrationName; sceneTop: number; glow: string; overlay?: string };

const SLIDES: Slide[] = [
  { scene: 'WelcomeScene1', sceneTop: 4, glow: '#3B2B23' },
  { scene: 'WelcomeScene2', sceneTop: 40, glow: '#2A2F3A', overlay: WELCOME_SCENE2_OVERLAY },
  { scene: 'WelcomeScene3', sceneTop: 40, glow: '#2F3328' },
];

/**
 * Welcome (build spec §9.1 #2): full-bleed dark carousel, 3 slides, auto-advance 3.5 s, swipe,
 * tappable dots. Layers bottom→top: radial glow + scene, vertical dark gradient, text, then the
 * header and buttons (which don't move with the slides).
 */
export function Welcome() {
  const { t } = useTranslation('auth');
  const { t: tc } = useTranslation('common');
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const language = usePrefs((s) => s.language);
  const [index, setIndex] = useState(0);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const indexRef = useRef(0);

  const show = useCallback(
    (i: number, animated = true) => {
      indexRef.current = i;
      setIndex(i);
      scroller.current?.scrollTo({ x: i * width, animated });
    },
    [width],
  );

  const restart = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => show((indexRef.current + 1) % SLIDES.length), AUTO_MS);
  }, [show]);

  // Auto-advance only while the screen is visible.
  useFocusEffect(
    useCallback(() => {
      restart();
      return () => {
        if (timer.current) clearInterval(timer.current);
        timer.current = null;
      };
    }, [restart]),
  );

  const onSwiped = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== indexRef.current) {
      indexRef.current = i;
      setIndex(i);
    }
    restart();
  };

  const texts = [
    { title: t('welcome.slide1Title'), body: t('welcome.slide1Body') },
    { title: t('welcome.slide2Title'), body: t('welcome.slide2Body') },
    { title: t('welcome.slide3Title'), body: t('welcome.slide3Body', { min: MIN_REDEEM_ELECTRICIAN }) },
  ];
  const sceneLeft = (width - SCENE_W) / 2;
  const languageName = tc(`languageNames.${language}`);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => timer.current && clearInterval(timer.current)}
        onMomentumScrollEnd={onSwiped}
        style={StyleSheet.absoluteFill}
      >
        {SLIDES.map((s, i) => (
          <View key={s.scene} style={{ width }} accessibilityElementsHidden={i !== index}>
            <SlideGlow id={`welcomeGlow${i}`} color={s.glow} />
            <View style={[styles.scene, { top: insets.top + s.sceneTop, left: sceneLeft }]} pointerEvents="none">
              <Illustration name={s.scene} width={SCENE_W} height={SCENE_H} />
              {s.overlay ? (
                <SvgXml xml={s.overlay} width={SCENE_W} height={SCENE_H} style={StyleSheet.absoluteFill} />
              ) : null}
            </View>
            <LinearGradient
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(12,11,10,0.88)', colors.welcomeBottom]}
              locations={[0, 0.22, 0.4, 0.66, 1]}
            />
            <View style={[styles.text, { bottom: 214 + insets.bottom }]}>
              <Txt s={30} w={800} lh={1.15} ls={-0.01} c={colors.white} align="center" accessibilityRole="header">
                {texts[i].title}
              </Txt>
              <Txt s={15} lh={1.5} c="rgba(255,255,255,0.82)" align="center" style={styles.body}>
                {texts[i].body}
              </Txt>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={[styles.header, { top: insets.top }]}>
        <View style={styles.brand}>
          <LogoTile size={38} symbol={22} radius={10} />
          <Txt s={18} w={800} c={colors.white}>
            {t('appName')}
          </Txt>
        </View>
        <Pressable
          onPress={() => go('Language', { from: 'welcome' })}
          style={styles.langPill}
          accessibilityRole="button"
          accessibilityLabel={t('welcome.changeLanguage', { language: languageName })}
        >
          <Icon name="globe" size={17} color={colors.white} strokeWidth={2} />
          <Txt s={14} w={700} c={colors.white}>
            {languageName}
          </Txt>
        </Pressable>
      </View>

      <View style={[styles.bottom, { paddingBottom: 26 + insets.bottom }]}>
        <View style={styles.dots}>
          {SLIDES.map((s, i) => (
            <Pressable
              key={s.scene}
              onPress={() => {
                show(i);
                restart();
              }}
              hitSlop={10}
              style={styles.dotBtn}
              accessibilityRole="button"
              accessibilityLabel={t('welcome.showSlide', { n: i + 1 })}
              accessibilityState={{ selected: i === index }}
            >
              <View style={i === index ? styles.dotOn : styles.dot} />
            </Pressable>
          ))}
        </View>
        <Pressable
          onPress={() => go('SignupRole')}
          style={({ pressed }) => [styles.btn, styles.btnRed, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Txt s={17} w={800} c={colors.white}>
            {t('welcome.createAccount')}
          </Txt>
        </Pressable>
        <Pressable
          onPress={() => go('Login')}
          style={({ pressed }) => [styles.btn, styles.btnOutline, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Txt s={17} w={800} c={colors.white}>
            {t('welcome.login')}
          </Txt>
        </Pressable>
      </View>
    </View>
  );
}

/** radial-gradient(120% 80% at 50% 30%, glow 0%, #151312 72%) */
function SlideGlow({ id, color }: { id: string; color: string }) {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <RadialGradient id={id} cx="50%" cy="30%" rx="120%" ry="80%" fx="50%" fy="30%">
          <Stop offset="0" stopColor={color} />
          <Stop offset="0.72" stopColor={colors.welcomeDark} />
          <Stop offset="1" stopColor={colors.welcomeDark} />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.welcomeDark },
  scene: { position: 'absolute', width: SCENE_W, height: SCENE_H },
  text: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 28, alignItems: 'center', gap: 10 },
  body: { maxWidth: 300 },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, gap: 12 },
  dots: { flexDirection: 'row', justifyContent: 'center', marginBottom: 8 },
  dotBtn: { width: 30, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.45)' },
  dotOn: { width: 22, height: 6, borderRadius: 99, backgroundColor: colors.white },
  btn: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  btnRed: { backgroundColor: colors.red },
  btnOutline: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)' },
  pressed: { opacity: 0.85 },
});
