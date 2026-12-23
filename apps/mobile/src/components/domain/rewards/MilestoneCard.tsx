import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { AccessibilityInfo, Animated, Easing, type LayoutChangeEvent, StyleSheet, View } from 'react-native';

import type { MilestoneLevel } from '@/api';
import { Icon } from '@/components/icons';
import { Card, Txt } from '@/components/ui';
import { feedback } from '@/services/feedback';
import { usePrefs } from '@/store/prefs';
import { useSession } from '@/store/session';
import { colors } from '@/theme';
import { groupIN } from '@/utils/format';
import { milestoneProgress } from '@/utils/milestones';

const FILL_MS = 1200;
const NODE = 14;
const MARKER = 30;
/** Room at each end of the track so the end nodes, the marker and their labels stay in the card. */
const INSET = 16;
const G_START = { x: 0, y: 0 };
const G_END = { x: 1, y: 0 };

/** Whether the phone's "reduce motion" setting is on (and follows changes to it). */
function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setOn(v));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

function Bold({ children }: { children?: ReactNode }) {
  return (
    <Txt s={14} w={800} c={colors.ink}>
      {children}
    </Txt>
  );
}

/**
 * My Rewards milestone card (ADR-0015 §2): a track with one node per level, the user's place on
 * it from lifetime earned points, and "You're Bronze · 760 points to Silver". Display only.
 *
 * Every time the screen comes into focus the fill runs from the start to the user's place
 * (1.2 s, easing out) with a bolt marker; nodes light up as it passes them, then the marker
 * pulses gently. With "reduce motion" on, everything appears in place.
 */
export function MilestoneCard({ levels, lifetimeEarned }: { levels: readonly MilestoneLevel[]; lifetimeEarned: number }) {
  const { t } = useTranslation('redeem');
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  const p = useMemo(() => milestoneProgress(levels, lifetimeEarned), [levels, lifetimeEarned]);
  const position = p?.position ?? 0;
  const last = levels.length - 1;
  const uid = useSession((s) => s.session?.uid);
  const levelIndex = p?.index ?? -1;

  // Once the fill reaches him: a chime if he's at a higher level than when he last looked (per
  // user, on this phone). The first look just remembers his level.
  const celebrate = useCallback(() => {
    const prefs = usePrefs.getState();
    if (!uid || levelIndex < 0 || !prefs.hydrated) return;
    if (prefs.seeMilestone(uid, levelIndex)) feedback.success();
  }, [uid, levelIndex]);

  useFocusEffect(
    useCallback(() => {
      if (width <= 0) return undefined;
      progress.stopAnimation();
      pulse.stopAnimation();
      pulse.setValue(0);
      if (reduceMotion) {
        progress.setValue(position);
        celebrate();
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
        toValue: position,
        duration: FILL_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      run.start(({ finished }) => {
        if (!finished) return;
        loop.start();
        celebrate();
      });
      return () => {
        run.stop();
        loop.stop();
      };
    }, [width, reduceMotion, position, progress, pulse, celebrate]),
  );

  if (!p || last < 1) return null;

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
  const slot = Math.min(w / last, 96);
  const summary = p.next
    ? t('milestones.a11yNext', { level: p.current.name, points: groupIN(p.toNext), next: p.next.name })
    : t('milestones.a11yTop', { level: p.current.name });

  return (
    <Card style={styles.card}>
      <View style={styles.head} accessible accessibilityLabel={summary}>
        <View style={styles.badge}>
          <Icon name="zap" size={18} color={colors.amberText} strokeWidth={2.4} />
        </View>
        <View style={styles.headText}>
          <Txt s={13} w={800} ls={0.08} c={colors.ink2}>
            {t('milestones.eyebrow')}
          </Txt>
          <Txt s={18} w={800} numberOfLines={1}>
            {p.current.name}
          </Txt>
        </View>
        <Txt s={13} w={700} c={colors.ink2}>
          {t('milestones.lifetime', { points: groupIN(Math.max(0, lifetimeEarned)) })}
        </Txt>
      </View>

      <View style={styles.trackWrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.track} onLayout={onLayout}>
          <View style={styles.rail} />
          <View style={styles.fillClip}>
            <Animated.View style={[styles.fill, fillStyle]}>
              <LinearGradient colors={colors.progress} start={G_START} end={G_END} style={StyleSheet.absoluteFill} />
            </Animated.View>
          </View>
          {levels.map((l, i) => {
            const at = i / last;
            const lit = progress.interpolate({
              inputRange: [at - 0.0001, at],
              outputRange: [0, 1],
              extrapolate: 'clamp',
            });
            return (
              <View key={`${l.name}-${i}`} style={[styles.node, { left: at * w - NODE / 2 }]}>
                <Animated.View style={[styles.nodeLit, { opacity: lit }]} />
                <View style={styles.nodeCore} />
              </View>
            );
          })}
          {width > 0 ? (
            <Animated.View style={[styles.marker, markerStyle]}>
              <Animated.View style={[styles.halo, haloStyle]} />
              <View style={styles.markerDot}>
                <Icon name="zap" size={16} color={colors.white} strokeWidth={2.4} />
              </View>
            </Animated.View>
          ) : null}
        </View>
        <View style={styles.labels}>
          {width > 0
            ? levels.map((l, i) => {
                const x = (i / last) * w;
                const left = Math.min(Math.max(x - slot / 2, -INSET), w + INSET - slot);
                const reached = i <= p.index;
                return (
                  <View key={`${l.name}-${i}`} style={[styles.label, { left, width: slot }]}>
                    <Txt s={12} w={reached ? 800 : 600} c={reached ? colors.ink : colors.ink2} align="center" numberOfLines={1}>
                      {l.name}
                    </Txt>
                    <Txt s={11} w={600} c={colors.placeholder} align="center" numberOfLines={1}>
                      {groupIN(l.points)}
                    </Txt>
                  </View>
                );
              })
            : null}
        </View>
      </View>

      <Txt s={14} c={colors.ink2} align="center" importantForAccessibility="no">
        {p.next ? (
          <Trans
            t={t}
            i18nKey="milestones.lineNext"
            values={{ level: p.current.name, points: groupIN(p.toNext), next: p.next.name }}
            components={{ b: <Bold /> }}
          />
        ) : (
          <Trans t={t} i18nKey="milestones.lineTop" values={{ level: p.current.name }} components={{ b: <Bold /> }} />
        )}
      </Txt>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 18 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: { flex: 1, gap: 2 },
  trackWrap: { paddingHorizontal: INSET },
  track: { height: MARKER, justifyContent: 'center' },
  rail: { position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 3, backgroundColor: colors.mute },
  fillClip: { position: 'absolute', left: 0, right: 0, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { ...StyleSheet.absoluteFill },
  node: {
    position: 'absolute',
    top: (MARKER - NODE) / 2,
    width: NODE,
    height: NODE,
    borderRadius: NODE / 2,
    backgroundColor: colors.dotInactive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeLit: { ...StyleSheet.absoluteFill, borderRadius: NODE / 2, backgroundColor: colors.highlightCurrent },
  nodeCore: { width: NODE - 6, height: NODE - 6, borderRadius: (NODE - 6) / 2, backgroundColor: colors.white },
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
  labels: { height: 34, marginTop: 6 },
  label: { position: 'absolute', top: 0, gap: 1 },
});
