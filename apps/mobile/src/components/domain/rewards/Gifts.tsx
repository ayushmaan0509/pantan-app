import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { type PropsWithChildren, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, Image, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Gift } from '@/api';
import { go } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { SectionHeader, Txt } from '@/components/ui';
import { useFeature, useGifts, useIsGuest } from '@/hooks/api';
import { useReduceMotion } from '@/hooks/motion';
import { colors } from '@/theme';
import { groupIN } from '@/utils/format';
import { giftNamesLine, giftProgress, nextGift, readyCount, spotlightGift } from '@/utils/gifts';

/*
 * Milestone gifts (ADR-0022, restyled by ADR-0024): the Home card, My Rewards' "Avail Gifts" card,
 * and the pieces the Gifts screen shares with them (picture, animated bar, 3D frame).
 */

export { useReduceMotion };

const FILL_MS = 1200;
const MARKER = 24;
const BAR = 8;
const G_START = { x: 0, y: 0 };
const G_END = { x: 1, y: 0 };
const G_DIAG = { x: 1, y: 1 };
const G_DOWN = { x: 0, y: 1 };
/** The frame's warm edge, gold to Pantan red. */
const EDGE = ['#FCD34D', '#F59E0B', colors.red] as const;
const FACE = [colors.white, '#FFF9F3'] as const;
/** Marquee speed, dp a second, and the space between two runs of the line. */
const MARQUEE_SPEED = 36;
const MARQUEE_GAP = 40;

/** The gift's picture, or the gift icon on the red tint. */
export function GiftThumb({ gift, size = 52 }: { gift: Pick<Gift, 'imageUrl'>; size?: number }) {
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.24) };
  if (gift.imageUrl) {
    return <Image source={{ uri: gift.imageUrl }} style={[styles.thumb, box]} resizeMode="cover" accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.thumb, styles.thumbNone, box]}>
      <Icon name="gift" size={Math.round(size * 0.46)} color={colors.red} strokeWidth={2} />
    </View>
  );
}

/**
 * Progress bar that runs from empty to `value` (0..1) each time the screen comes into focus
 * (1.2 s, easing out). With `marker`, a bolt rides the fill's head and pulses gently once it
 * arrives. With "reduce motion" on, it appears in place.
 */
export function GiftBar({ value, marker }: { value: number; marker?: boolean }) {
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const target = Math.max(0, Math.min(1, value));

  useFocusEffect(
    useCallback(() => {
      if (width <= 0) return undefined;
      progress.stopAnimation();
      pulse.stopAnimation();
      pulse.setValue(0);
      if (reduceMotion) {
        progress.setValue(target);
        return undefined;
      }
      progress.setValue(0);
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      );
      const run = Animated.timing(progress, {
        toValue: target,
        duration: FILL_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      run.start(({ finished }) => {
        if (finished && marker) loop.start();
      });
      return () => {
        run.stop();
        loop.stop();
      };
    }, [width, reduceMotion, target, marker, progress, pulse]),
  );

  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const w = Math.max(width, 1);
  // A full-width bar scaled from its left edge: scaleX works around the centre, so shift it back.
  const fillStyle = {
    transform: [
      { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-w / 2, 0] }) },
      { scaleX: progress.interpolate({ inputRange: [0, 1], outputRange: [0.0001, 1] }) },
    ],
  };
  const markerStyle = {
    transform: [
      { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-MARKER / 2, w - MARKER / 2] }) },
      { scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) },
    ],
  };
  const haloStyle = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
  };

  return (
    <View
      style={[styles.barWrap, marker && styles.barWrapMarker]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={[styles.track, marker && styles.trackMarker]} onLayout={onLayout}>
        <View style={styles.rail} />
        <View style={styles.fillClip}>
          <Animated.View style={[styles.fill, fillStyle]}>
            <LinearGradient colors={colors.progress} start={G_START} end={G_END} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </View>
        {marker && width > 0 ? (
          <Animated.View style={[styles.marker, markerStyle]}>
            <Animated.View style={[styles.halo, haloStyle]} />
            <View style={styles.markerDot}>
              <Icon name="zap" size={13} color={colors.white} strokeWidth={2.4} />
            </View>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

/** "450 / 500 pts" on the left; "50 more points" or "Ready to redeem" on the right. */
export function GiftProgressLine({ points, available, small }: { points: number; available: number; small?: boolean }) {
  const { t } = useTranslation('redeem');
  const p = giftProgress(points, available);
  const s = small ? 13 : 14;
  return (
    <View style={styles.line}>
      <Txt s={s} w={700}>
        {t('gifts.progress', { have: groupIN(Math.min(Math.max(0, available), points)), points: groupIN(points) })}
      </Txt>
      {p.ready ? (
        <Txt s={s} w={800} c={colors.greenText}>
          {t('gifts.ready')}
        </Txt>
      ) : (
        <Txt s={s} w={600} c={colors.ink2}>
          {t('gifts.more', { points: groupIN(p.short) })}
        </Txt>
      )}
    </View>
  );
}

/**
 * ADR-0024's gift card frame: a subtle 3D look, a warm gold-to-red edge, a soft layered shadow
 * and a faintly warm face. Pressable when `onPress` is given.
 */
export function GiftFrame({
  children,
  onPress,
  accessibilityLabel,
}: PropsWithChildren<{ onPress?: () => void; accessibilityLabel?: string }>) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.frame, pressed && styles.framePressed]}
    >
      <LinearGradient colors={EDGE} start={G_START} end={G_DIAG} style={styles.edge}>
        <LinearGradient colors={FACE} start={G_START} end={G_DOWN} style={styles.face}>
          {children}
        </LinearGradient>
      </LinearGradient>
    </Pressable>
  );
}

/**
 * A line of text that keeps running right to left, looping without a seam, while the screen is in
 * focus. With "reduce motion" on it stands still and ends in "…".
 */
export function Marquee({ text }: { text: string }) {
  const reduceMotion = useReduceMotion();
  const [box, setBox] = useState(0);
  const [run, setRun] = useState(0);
  const [x] = useState(() => new Animated.Value(0));

  useFocusEffect(
    useCallback(() => {
      x.setValue(0);
      if (reduceMotion || run <= 0) return undefined;
      const loop = Animated.loop(
        Animated.timing(x, {
          toValue: -run,
          duration: Math.max(4000, Math.round((run / MARQUEE_SPEED) * 1000)),
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      loop.start();
      return () => loop.stop();
    }, [reduceMotion, run, x]),
  );

  const line = (
    <Txt s={13} w={700} c={colors.amberText} numberOfLines={1}>
      {text}
    </Txt>
  );
  if (reduceMotion) return <View style={styles.marquee}>{line}</View>;
  // Enough copies to cover the box while the first one slides out.
  const copies = run > 0 ? Math.max(2, Math.ceil(box / run) + 1) : 1;
  return (
    <View
      style={styles.marquee}
      onLayout={(e) => setBox(Math.round(e.nativeEvent.layout.width))}
      pointerEvents="none"
      accessible
      accessibilityLabel={text}
    >
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.marqueeContent}>
        <Animated.View style={[styles.marqueeRow, { transform: [{ translateX: x }] }]}>
          {Array.from({ length: copies }, (_, i) => (
            <View
              key={i}
              style={styles.marqueeCopy}
              onLayout={i === 0 ? (e) => setRun(Math.round(e.nativeEvent.layout.width)) : undefined}
            >
              {line}
            </View>
          ))}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

/**
 * The gifts to show, or null to hide the card: electricians and dealers, with the `gifts`
 * switch on, once loaded, and only when Pantan has added some.
 */
function useShownGifts() {
  const on = useFeature('gifts');
  const q = useGifts({ enabled: on });
  if (!on || !q.data || q.data.gifts.length === 0) return null;
  return q.data;
}

/**
 * Home (electrician and dealer): the spotlight gift — the dearest he can redeem now, else his
 * next goal — with the running bar, in ADR-0024's frame. Taps through to Gifts. When he can
 * redeem it, a Redeem button (ADR-0022 §3) that also opens Gifts, which asks to confirm; a guest,
 * who can't redeem, doesn't get the button.
 */
export function GiftHomeCard() {
  const { t } = useTranslation('redeem');
  const guest = useIsGuest();
  const data = useShownGifts();
  if (!data) return null;
  const gift = spotlightGift(data.gifts, data.available);
  if (!gift) return null;
  const p = giftProgress(gift.points, data.available);
  const have = groupIN(Math.min(Math.max(0, data.available), gift.points));
  return (
    <GiftFrame
      onPress={() => go('Gifts')}
      accessibilityLabel={t('gifts.a11yCard', { name: gift.name, have, points: groupIN(gift.points) })}
    >
      <View style={styles.head}>
        <GiftThumb gift={gift} size={64} />
        <View style={styles.headText}>
          <Txt s={12} w={800} ls={0.08} c={colors.ink2}>
            {t('gifts.eyebrow')}
          </Txt>
          <Txt s={17} w={800} numberOfLines={1}>
            {gift.name}
          </Txt>
          <Txt s={14} w={700} c={colors.red}>
            {t('gifts.points', { points: groupIN(gift.points) })}
          </Txt>
        </View>
        <Icon name="chevronRight" size={22} color={colors.ink2} strokeWidth={2.2} />
      </View>
      <GiftBar value={p.fraction} marker />
      <GiftProgressLine points={gift.points} available={data.available} />
      {p.ready && !guest ? (
        <Pressable
          onPress={() => go('Gifts')}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${t('gifts.redeem')}: ${gift.name}`}
          style={({ pressed }) => [styles.homeRedeem, pressed && styles.homeRedeemPressed]}
        >
          <Icon name="gift" size={14} color={colors.white} strokeWidth={2.2} />
          <Txt s={13} w={800} c={colors.white}>
            {t('gifts.redeem')}
          </Txt>
        </Pressable>
      ) : null}
    </GiftFrame>
  );
}

/**
 * My Rewards (electrician and dealer), ADR-0024 §1: the "Avail Gifts" section — the next gift with
 * its running bar, and a never-ending line of every gift. The whole card opens Gifts. Nothing at
 * all (not even the heading) with the switch off, while loading, or with no gifts.
 */
export function AvailGifts() {
  const { t } = useTranslation('redeem');
  const data = useShownGifts();
  if (!data) return null;
  const gift = nextGift(data.gifts, data.available);
  if (!gift) return null;
  const p = giftProgress(gift.points, data.available);
  const ready = readyCount(data.gifts, data.available);
  const have = groupIN(Math.min(Math.max(0, data.available), gift.points));
  return (
    <>
      <SectionHeader title={t('gifts.availTitle')} />
      <GiftFrame
        onPress={() => go('Gifts')}
        accessibilityLabel={t('gifts.a11yAvail', { name: gift.name, have, points: groupIN(gift.points), count: ready })}
      >
        <View style={styles.cardHead}>
          <View style={styles.cardHeadIcon}>
            <Icon name="gift" size={18} color={colors.red} strokeWidth={2.2} />
          </View>
          <Txt s={16} w={800} style={styles.cardHeadTitle}>
            {t('gifts.title')}
          </Txt>
          {ready > 0 ? (
            <View style={styles.readyChip}>
              <Txt s={12} w={800} c={colors.greenText}>
                {t('gifts.readyChip', { count: ready })}
              </Txt>
            </View>
          ) : null}
          <Icon name="chevronRight" size={20} color={colors.ink2} strokeWidth={2.2} />
        </View>
        <View style={styles.head}>
          <GiftThumb gift={gift} size={64} />
          <View style={styles.headText}>
            <Txt s={12} w={800} ls={0.08} c={colors.ink2}>
              {p.ready ? t('gifts.eyebrowReady') : t('gifts.eyebrowNext')}
            </Txt>
            <Txt s={17} w={800} numberOfLines={1}>
              {gift.name}
            </Txt>
            <Txt s={14} w={700} c={colors.red}>
              {t('gifts.points', { points: groupIN(gift.points) })}
            </Txt>
          </View>
        </View>
        <GiftBar value={p.fraction} marker />
        <GiftProgressLine points={gift.points} available={data.available} />
        <View style={styles.band}>
          <Icon name="star" size={14} color={colors.amberStar} strokeWidth={2.2} />
          <Marquee text={t('gifts.marquee', { names: giftNamesLine(data.gifts) })} />
        </View>
      </GiftFrame>
    </>
  );
}

const FACE_PAD = 16;

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headText: { flex: 1, minWidth: 0, gap: 2 },
  thumb: { backgroundColor: colors.mute },
  thumbNone: { backgroundColor: colors.redTint, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  homeRedeem: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.red,
  },
  homeRedeemPressed: { opacity: 0.85 },
  frame: {
    borderRadius: 22,
    boxShadow:
      '0 1px 2px rgba(122,40,12,0.10), 0 6px 14px rgba(200,16,46,0.09), 0 16px 30px rgba(154,100,18,0.10)',
  },
  framePressed: { transform: [{ scale: 0.985 }], opacity: 0.96 },
  edge: { borderRadius: 22, padding: 1.5 },
  face: { borderRadius: 20.5, padding: FACE_PAD, gap: 14, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardHeadIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadTitle: { flex: 1 },
  readyChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.greenTint,
  },
  band: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: -FACE_PAD,
    marginBottom: -FACE_PAD,
    marginTop: -2,
    paddingHorizontal: FACE_PAD,
    paddingVertical: 10,
    backgroundColor: colors.amberTint,
    borderTopWidth: 1,
    borderTopColor: colors.amberBorder,
  },
  marquee: { flex: 1, minWidth: 0, overflow: 'hidden' },
  marqueeContent: { flexGrow: 0 },
  marqueeRow: { flexDirection: 'row' },
  marqueeCopy: { paddingRight: MARQUEE_GAP },
  barWrap: {},
  barWrapMarker: { paddingHorizontal: MARKER / 2 },
  track: { height: BAR, justifyContent: 'center' },
  trackMarker: { height: MARKER },
  rail: { position: 'absolute', left: 0, right: 0, height: BAR, borderRadius: BAR / 2, backgroundColor: colors.mute },
  fillClip: { position: 'absolute', left: 0, right: 0, height: BAR, borderRadius: BAR / 2, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFill },
  marker: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: MARKER,
    height: MARKER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: { ...StyleSheet.absoluteFill, borderRadius: MARKER / 2, backgroundColor: colors.red },
  markerDot: {
    width: MARKER,
    height: MARKER,
    borderRadius: MARKER / 2,
    backgroundColor: colors.red,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 6px rgba(200,16,46,0.35)',
  },
});
