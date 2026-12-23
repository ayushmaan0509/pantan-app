import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg';

import { api, type Session } from '@/api';
import { ILLUSTRATIONS } from '@/components/illustrations/xml';
import { useApiMutation } from '@/hooks/api';
import { useSession } from '@/store/session';
import { fontFamily } from '@/theme';

/** The sound of the client's splash clip (assets/videos/splash.mp4), without the picture. */
const SPLASH_SOUND = require('../../../assets/videos/splash-sound.m4a');

/** The clip's length. The animation below follows its timeline. */
const DURATION_MS = 5700;

// The client's splash clip, redrawn as vectors so it's sharp and centred on every screen
// (the 720p clip was cropped and blurry on tall phones). Same story, same timing:
// black → a glowing neon "P" flickers on → the background warms to deep red, then Pantan
// orange-red → the full logo lands → "ELECTRICAL ACCESSORIES" → a lens flare sweeps across.

/** The wordmark alone: the lockup artwork cropped to its lower line (PANTAN). */
const WORDMARK_XML = ILLUSTRATIONS.PantanLockup.xml.replace(/viewBox="[^"]*"/, 'viewBox="2 43.5 148 27"');
const WORDMARK_RATIO = 148 / 27;
const SYMBOL_XML = ILLUSTRATIONS.PantanSymbol.xml;
const NEON_GROW = 1.12;
const SYMBOL_RATIO = 53 / 41;

const ORANGE_RED = '#D8432B';
const ORANGE_RED_EDGE = '#B8321F';
const MAROON = '#5E1A12';

/** One 0→1 value driven along the timeline. */
function useTimeline() {
  return useMemo(
    () => ({
      neon: new Animated.Value(0),
      neonOut: new Animated.Value(0),
      maroon: new Animated.Value(0),
      red: new Animated.Value(0),
      logo: new Animated.Value(0),
      tagline: new Animated.Value(0),
      flare: new Animated.Value(0),
      bokeh: new Animated.Value(0),
    }),
    [],
  );
}

const ease = Easing.out(Easing.cubic);
const to = (v: Animated.Value, toValue: number, duration: number, easing = ease) =>
  Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });
const at = (ms: number, anim: Animated.CompositeAnimation) => Animated.sequence([Animated.delay(ms), anim]);

/**
 * Splash (build spec §9.1 #1, now the client's splash animation). It plays with sound while the
 * stored session is checked, then hands the session to the store once both are done. The
 * RootNavigator then shows Welcome (no session) or the role's Home. Tapping skips the rest of
 * the animation but still waits for the check.
 */
export function Splash() {
  const { t } = useTranslation('auth');
  const { width: W, height: H } = useWindowDimensions();
  const { mutateAsync: check } = useApiMutation(() => api.getSession());
  const finish = useRef<() => void>(() => {});
  const v = useTimeline();

  const sound = useVideoPlayer(SPLASH_SOUND, (p) => {
    p.loop = false;
    p.muted = false;
    p.play();
  });
  // The animation, not the sound, decides when the splash ends, so a sound that fails to play
  // changes nothing.

  // Layout: the logo row is 80% of the screen width, centred on both axes.
  const wordH = Math.round((W * 0.8) / (2.0 + 0.28 + WORDMARK_RATIO));
  const symbolH = Math.round(wordH * 1.55);
  const symbolW = Math.round(symbolH * SYMBOL_RATIO);
  const wordW = Math.round(wordH * WORDMARK_RATIO);
  const gap = Math.round(wordH * 0.28);
  // The neon "P" is drawn at its largest size (the end of its 1.12x grow) and scaled down from
  // there, so Android never enlarges the rendered bitmap and the edges stay crisp.
  const neonH = Math.round(W * 0.34 * NEON_GROW);

  useEffect(() => {
    let alive = true;
    const run = Animated.parallel([
      // The neon "P" flickers on like a tube lighting up.
      at(
        150,
        Animated.sequence([
          to(v.neon, 0.7, 180),
          to(v.neon, 0.2, 90, Easing.linear),
          to(v.neon, 0.9, 120),
          to(v.neon, 0.45, 80, Easing.linear),
          to(v.neon, 1, 260),
        ]),
      ),
      at(700, to(v.maroon, 1, 650, Easing.inOut(Easing.quad))),
      at(1300, to(v.red, 1, 750, Easing.inOut(Easing.quad))),
      at(1750, to(v.neonOut, 1, 450)),
      at(1850, to(v.logo, 1, 650)),
      at(2350, to(v.tagline, 1, 550)),
      at(2000, to(v.bokeh, 1, 3700, Easing.inOut(Easing.sin))),
      at(2700, to(v.flare, 1, 2500, Easing.inOut(Easing.sin))),
    ]);
    const played = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, DURATION_MS);
      finish.current = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    run.start();
    const session = check().catch((): Session | null => null);
    void Promise.all([session, played]).then(([s]) => {
      if (!alive) return;
      // Paused or closed by Pantan (ADR-0014 §3): sign out and say why on Login.
      if (s && (s.status === 'BLOCKED' || s.status === 'TERMINATED')) {
        void api.logout().catch(() => undefined);
        useSession.getState().signOut(t(s.status === 'BLOCKED' ? 'accountPaused' : 'accountClosed'));
        return;
      }
      useSession.getState().setChecked(s);
    });
    return () => {
      alive = false;
      run.stop();
    };
  }, [check, v, t]);

  const logoRowW = symbolW + gap + wordW;
  const flareX = v.flare.interpolate({ inputRange: [0, 1], outputRange: [-logoRowW * 0.75, logoRowW * 0.75] });
  const flareOpacity = v.flare.interpolate({ inputRange: [0, 0.15, 0.85, 1], outputRange: [0, 1, 1, 0] });
  const neonOpacity = Animated.multiply(v.neon, v.neonOut.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }));
  const neonScale = v.neonOut.interpolate({ inputRange: [0, 1], outputRange: [1 / NEON_GROW, 1] });

  return (
    <Pressable
      style={styles.root}
      onPress={() => {
        sound.pause();
        finish.current();
      }}
      accessibilityRole="button"
      accessibilityLabel={t('splash.open')}
    >
      <StatusBar style="light" />

      {/* Background: black, warming to deep red, then Pantan orange-red with a soft centre glow. */}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: MAROON, opacity: v.maroon }]} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: v.red }]}>
        <Svg width={W} height={H}>
          <Defs>
            <RadialGradient id="bg" cx="50%" cy="50%" r="75%">
              <Stop offset="0" stopColor="#E65236" />
              <Stop offset="0.55" stopColor={ORANGE_RED} />
              <Stop offset="1" stopColor={ORANGE_RED_EDGE} />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width={W} height={H} fill="url(#bg)" />
        </Svg>
      </Animated.View>

      {/* Drifting bokeh, as in the clip. */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: v.bokeh.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.55, 0.25] }),
            transform: [{ translateX: v.bokeh.interpolate({ inputRange: [0, 1], outputRange: [-W * 0.05, W * 0.05] }) }],
          },
        ]}
      >
        <View style={[styles.bokeh, { width: W * 0.42, height: W * 0.42, borderRadius: W, left: W * 0.08, top: H * 0.5 }]} />
        <View style={[styles.bokeh, { width: W * 0.26, height: W * 0.26, borderRadius: W, left: W * 0.62, top: H * 0.56 }]} />
        <View style={[styles.bokeh, { width: W * 0.14, height: W * 0.14, borderRadius: W, left: W * 0.55, top: H * 0.38 }]} />
      </Animated.View>

      <View style={styles.center} pointerEvents="none">
        {/* The neon "P" on black: a crisp symbol over one soft warm glow. */}
        <Animated.View style={[styles.layer, { opacity: neonOpacity, transform: [{ scale: neonScale }] }]}>
          <View style={styles.layer}>
            <Svg width={neonH * 2.4} height={neonH * 2.4}>
              <Defs>
                <RadialGradient id="neonGlow" cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor="#FF7A62" stopOpacity="0.55" />
                  <Stop offset="0.45" stopColor="#E8432C" stopOpacity="0.22" />
                  <Stop offset="1" stopColor="#E8432C" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Rect x={0} y={0} width={neonH * 2.4} height={neonH * 2.4} fill="url(#neonGlow)" />
            </Svg>
          </View>
          <SvgXml xml={SYMBOL_XML} height={neonH} width={Math.round(neonH * SYMBOL_RATIO)} color="#FFF1EC" />
        </Animated.View>

        {/* The full logo: symbol + PANTAN®, with the tagline under the wordmark. */}
        <Animated.View
          style={{
            opacity: v.logo,
            transform: [{ scale: v.logo.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          }}
        >
          <View style={styles.row}>
            <SvgXml xml={SYMBOL_XML} height={symbolH} width={symbolW} color="#FFFFFF" />
            <View style={{ marginLeft: gap }}>
              <View style={styles.row}>
                <SvgXml xml={WORDMARK_XML} height={wordH} width={wordW} color="#FFFFFF" />
                <Animated.Text style={[styles.reg, { fontSize: Math.max(8, wordH * 0.22) }]}>®</Animated.Text>
              </View>
              <Animated.Text
                style={[
                  styles.tagline,
                  {
                    fontSize: Math.max(9, wordH * 0.27),
                    letterSpacing: wordH * 0.055,
                    marginTop: wordH * 0.16,
                    opacity: v.tagline,
                    transform: [{ translateY: v.tagline.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }],
                  },
                ]}
              >
                ELECTRICAL ACCESSORIES
              </Animated.Text>
            </View>
          </View>

          {/* Lens flare sweeping across the logo. */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.flare,
              {
                left: (logoRowW - W) / 2,
                top: (symbolH - wordH * 3) / 2,
                opacity: flareOpacity,
                transform: [{ translateX: flareX }],
              },
            ]}
          >
            <Svg width={W} height={wordH * 3}>
              <Defs>
                <RadialGradient id="flareCore" cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
                  <Stop offset="0.25" stopColor="#FFE7D6" stopOpacity="0.55" />
                  <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                </RadialGradient>
                <LinearGradient id="flareStreak" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                  <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.7" />
                  <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={wordH * 1.5 - 1} width={W} height={2} fill="url(#flareStreak)" />
              <Rect x={W / 2 - wordH * 1.2} y={wordH * 0.3} width={wordH * 2.4} height={wordH * 2.4} fill="url(#flareCore)" />
            </Svg>
          </Animated.View>
        </Animated.View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  layer: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  reg: { color: '#FFFFFF', fontFamily: fontFamily[600], alignSelf: 'flex-start', marginLeft: 2, marginTop: -2 },
  tagline: { color: 'rgba(255,255,255,0.94)', fontFamily: fontFamily[700] },
  bokeh: { position: 'absolute', backgroundColor: 'rgba(255,190,170,0.16)', borderWidth: 1, borderColor: 'rgba(255,220,205,0.22)' },
  flare: { position: 'absolute' },
});
