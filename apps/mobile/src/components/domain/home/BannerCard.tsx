import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icons';
import { Txt } from '@/components/ui';
import { colors, shadows } from '@/theme';

import { BANNER_STOPS, GoldCoin, RadialFill } from './primitives';

type Props = {
  /** "LIVE SCHEME", "NEW OFFER", "NEW LAUNCH". */
  pill: string;
  /** Top-right slot: the translucent "Ends in 6d 14h" pill on Home, "1/3" on Offers. */
  right?: ReactNode;
  eyebrow: string;
  title: string;
  subtitle: string;
  coinBig: string;
  coinSmall: string;
  /** Extra block above the CTA (Offers' countdown boxes). */
  children?: ReactNode;
  ctaLabel: string;
  onCta: () => void;
};

/**
 * One scheme banner slide (BS §8): radial red card, radius 24, padding 16/16/16/18, red glow,
 * decorative dots and circle, LIVE pill + right pill, eyebrow/title/subtitle with a 100 dp gold
 * coin, and the full-width white radial CTA pill (48 tall, red 16/800 + arrow).
 */
export function BannerCard({ pill, right, eyebrow, title, subtitle, coinBig, coinSmall, children, ctaLabel, onCta }: Props) {
  return (
    <View style={styles.shadow}>
      <View style={styles.card}>
        <RadialFill cx={0.88} cy={0.12} rx={1.3} ry={1.2} stops={BANNER_STOPS} />
        <View pointerEvents="none" style={[styles.deco, styles.dot1]} />
        <View pointerEvents="none" style={[styles.deco, styles.dot2]} />
        <View pointerEvents="none" style={[styles.deco, styles.circle]} />

        <View style={styles.topRow}>
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Txt s={11.5} w={800} ls={0.06} c={colors.livePillText} numberOfLines={1}>
              {pill}
            </Txt>
          </View>
          {right}
        </View>

        <View style={styles.middle}>
          <View style={styles.texts}>
            <Txt s={11} w={800} ls={0.14} c={colors.eyebrowGold}>
              {eyebrow}
            </Txt>
            <Txt s={25} w={800} lh={1.1} ls={-0.01} c={colors.white}>
              {title}
            </Txt>
            <Txt s={13} lh={1.4} c={colors.white} style={styles.sub}>
              {subtitle}
            </Txt>
          </View>
          <GoldCoin big={coinBig} small={coinSmall} />
        </View>

        {children}

        <Pressable
          onPress={onCta}
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          style={({ pressed }) => [styles.ctaShadow, pressed && styles.pressed]}
        >
          <View style={styles.cta}>
            <RadialFill
              cx={0.5}
              cy={0.5}
              rx={0.6}
              ry={1.4}
              stops={[
                [0, '#FFF1C9'],
                [0.7, colors.white],
                [1, colors.white],
              ]}
            />
            <Txt s={16} w={800} c={colors.red}>
              {ctaLabel}
            </Txt>
            <Icon name="arrowRightBold" size={18} color={colors.red} strokeWidth={2.6} />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

/** "Ends in 6d 14h" / "Till 31 Oct": translucent white pill, 26 tall, 12/700. */
export function BannerRightPill({ label }: { label: string }) {
  return (
    <View style={styles.rightPill}>
      <Txt s={12} w={700} c={colors.white} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: { borderRadius: 24, backgroundColor: colors.red, ...shadows.banner },
  card: {
    borderRadius: 24,
    overflow: 'hidden',
    paddingTop: 16,
    paddingRight: 16,
    paddingBottom: 16,
    paddingLeft: 18,
    gap: 12,
  },
  deco: { position: 'absolute', borderRadius: 999 },
  dot1: { left: '62%', top: 18, width: 6, height: 6, backgroundColor: 'rgba(255,255,255,0.55)' },
  dot2: { left: '48%', top: '64%', width: 4, height: 4, backgroundColor: 'rgba(255,255,255,0.35)' },
  circle: { right: -40, bottom: -60, width: 180, height: 180, backgroundColor: 'rgba(255,255,255,0.06)' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: colors.livePill,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.red },
  rightPill: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  middle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  texts: { flex: 1, minWidth: 0, gap: 4 },
  sub: { opacity: 0.9 },
  ctaShadow: { borderRadius: 999, backgroundColor: colors.white, ...shadows.bannerCta },
  cta: {
    height: 48,
    borderRadius: 999,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pressed: { opacity: 0.9 },
});
