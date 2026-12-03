import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icons';
import { colors, radii } from '@/theme';

import { Txt } from './Txt';

/* Building blocks shared by the scan, redeem, settle, request and claim flows (build spec §8). */

// ------------------------------------------------------------------ Hero

export type HeroTone = 'green' | 'amber' | 'ink' | 'red';

const HERO: Record<HeroTone, { outer: string; inner: string }> = {
  green: { outer: colors.greenTint, inner: colors.green },
  amber: { outer: colors.amberTint, inner: colors.amberStar },
  ink: { outer: colors.mute, inner: colors.ink },
  red: { outer: colors.errorTint, inner: colors.errorText },
};

const HERO_ICON: Partial<Record<IconName, { size: number; sw: number }>> = {
  check: { size: 40, sw: 3.2 },
  close: { size: 36, sw: 3.2 },
  undo: { size: 36, sw: 2.6 },
  alert: { size: 36, sw: 2.6 },
  pause: { size: 34, sw: 2 },
  clock: { size: 38, sw: 2.6 },
  cash: { size: 38, sw: 2.4 },
};

/**
 * Result-screen hero: 104 dp tinted circle, 72 dp solid inner circle with a white icon,
 * title 28/800, subtitle 16 ink2 (max 310). Pass rich subtitles as children (bold spans).
 */
export function Hero({
  tone,
  icon,
  title,
  subtitle,
  children,
}: PropsWithChildren<{ tone: HeroTone; icon: IconName; title: string; subtitle?: ReactNode }>) {
  const c = HERO[tone];
  const i = HERO_ICON[icon] ?? { size: 38, sw: 2.6 };
  return (
    <View style={styles.hero}>
      <View style={[styles.heroOuter, { backgroundColor: c.outer }]}>
        <View style={[styles.heroInner, { backgroundColor: c.inner }]}>
          <Icon name={icon} size={i.size} color={colors.white} strokeWidth={i.sw} />
        </View>
      </View>
      <Txt s={28} w={800} ls={-0.01} align="center" style={styles.heroTitle} accessibilityRole="header">
        {title}
      </Txt>
      {subtitle !== undefined ? (
        <Txt s={16} lh={1.5} c={colors.ink2} align="center" style={styles.heroSub}>
          {subtitle}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

/** Inline bold run inside a Hero subtitle or InfoBox: `<B>₹500</B>`. */
export function B({ children, c = colors.ink }: PropsWithChildren<{ c?: string }>) {
  return (
    <Txt s={16} w={700} c={c}>
      {children}
    </Txt>
  );
}

// ------------------------------------------------------------------ BigAmountCard

/** "YOU GET CASH / ₹500 / 500 points will be held…": radius 22, padding 20, 46/800 amount. */
export function BigAmountCard({ eyebrow, amount, caption }: { eyebrow: string; amount: string; caption?: ReactNode }) {
  return (
    <View style={styles.bigAmount}>
      <Txt s={13} w={800} ls={0.1} c={colors.ink2} align="center">
        {eyebrow}
      </Txt>
      <Txt s={46} w={800} lh={1.05} ls={-0.02} align="center">
        {amount}
      </Txt>
      {caption ? (
        <Txt s={14} c={colors.ink2} align="center">
          {caption}
        </Txt>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ Banners

/** Green "Dealer verified" / "QR code verified" strip. */
export function VerifiedBanner({ label }: { label: string }) {
  return (
    <View style={[styles.banner, { backgroundColor: colors.greenTint }]}>
      <Icon name="check" size={20} color={colors.greenText} strokeWidth={2.8} />
      <Txt s={15} w={700} c={colors.greenText}>
        {label}
      </Txt>
    </View>
  );
}

/** Amber "◷ Waiting for Nabil to confirm" / grey "↺ Arup cancelled…" strips. */
export function StatusStrip({ tone, icon, label }: { tone: 'amber' | 'grey' | 'green'; icon: IconName; label: string }) {
  // Exact HTML pairs: amber text #7A4E0B with a #B7791F icon; grey strip uses ink.
  const map = {
    amber: { bg: colors.amberTint, fg: colors.amberText, icon: colors.amberStar },
    grey: { bg: colors.mute, fg: colors.ink, icon: colors.ink },
    green: { bg: colors.greenTint, fg: colors.greenText, icon: colors.greenText },
  }[tone];
  return (
    <View style={[styles.banner, { backgroundColor: map.bg }]}>
      <Icon name={icon} size={20} color={map.icon} strokeWidth={2.4} />
      <Txt s={15} w={700} c={map.fg} style={styles.flex}>
        {label}
      </Txt>
    </View>
  );
}

// ------------------------------------------------------------------ PartyCard

/**
 * Counterparty card: 56 dp initials avatar (redTint/red), name 18/800, subtitle 13. Businesses
 * get a rounded square, people (electricians) a circle — pass `round`.
 */
export function PartyCard({
  initials,
  name,
  subtitle,
  round,
}: {
  initials: string;
  name: string;
  subtitle: string;
  round?: boolean;
}) {
  return (
    <View style={styles.party}>
      <View style={[styles.partyAvatar, round && { borderRadius: 28 }]}>
        <Txt s={20} w={800} c={colors.red}>
          {initials}
        </Txt>
      </View>
      <View style={styles.partyText}>
        <Txt s={18} w={800}>
          {name}
        </Txt>
        <Txt s={13} c={colors.ink2}>
          {subtitle}
        </Txt>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ InfoBox

export type InfoTone = 'neutral' | 'amber' | 'green' | 'red';

const INFO: Record<InfoTone, { bg: string; border: string; fg: string }> = {
  neutral: { bg: colors.white, border: colors.line, fg: colors.ink2 },
  amber: { bg: colors.amberTint, border: colors.amberBorder, fg: colors.amberText },
  green: { bg: colors.greenTint, border: colors.greenBorder, fg: colors.greenText },
  red: { bg: colors.errorTint, border: colors.errorTint, fg: colors.errorText },
};

/** Icon + text note (padding 14/16, radius 16, 14/1.5). */
export function InfoBox({
  icon = 'info',
  tone = 'neutral',
  children,
  style,
}: PropsWithChildren<{ icon?: IconName; tone?: InfoTone; style?: StyleProp<ViewStyle> }>) {
  const c = INFO[tone];
  return (
    <View style={[styles.info, { backgroundColor: c.bg, borderColor: c.border }, style]}>
      <Icon name={icon} size={20} color={c.fg} />
      <Txt s={14} lh={1.5} c={c.fg} style={styles.flex}>
        {children}
      </Txt>
    </View>
  );
}

// ------------------------------------------------------------------ Timeline

export type TimelineStep = { state: 'done' | 'now' | 'todo'; title: string; subtitle?: string };

/** Done = green check + green line; now = amber clock ring; todo = dashed grey circle, grey title. */
export function Timeline({ steps, style }: { steps: TimelineStep[]; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.timeline, style]}>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <View key={i} style={styles.tlRow}>
            <View style={styles.tlRail}>
              {s.state === 'done' ? (
                <View style={[styles.tlDot, { backgroundColor: colors.green }]}>
                  <Icon name="check" size={18} color={colors.white} strokeWidth={3} />
                </View>
              ) : s.state === 'now' ? (
                <View style={[styles.tlDot, styles.tlNow]}>
                  <Icon name="clock" size={17} color={colors.amberTextStrong} strokeWidth={2.6} />
                </View>
              ) : (
                <View style={[styles.tlDot, styles.tlTodo]} />
              )}
              {!last ? (
                <View style={[styles.tlLine, { backgroundColor: s.state === 'done' ? colors.green : '#E0DBD5' }]} />
              ) : null}
            </View>
            <View style={[styles.tlText, { paddingBottom: last ? 0 : 14 }]}>
              <Txt s={16} w={700} c={s.state === 'todo' ? colors.placeholder : colors.ink}>
                {s.title}
              </Txt>
              {s.subtitle ? (
                <Txt s={14} c={colors.ink2}>
                  {s.subtitle}
                </Txt>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { alignItems: 'center', gap: 12, paddingTop: 12 },
  heroOuter: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center' },
  heroInner: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { marginTop: 4 },
  heroSub: { maxWidth: 310 },
  bigAmount: {
    borderRadius: radii.cardBig,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 20,
    alignItems: 'center',
    gap: 4,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radii.md,
  },
  party: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radii.card,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  partyAvatar: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partyText: { flex: 1, gap: 3 },
  info: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  timeline: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    padding: 18,
  },
  tlRow: { flexDirection: 'row', gap: 14 },
  tlRail: { alignItems: 'center', gap: 4 },
  tlDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  tlNow: { backgroundColor: colors.amberTint, borderWidth: 2, borderColor: colors.amberStar },
  tlTodo: { backgroundColor: colors.white, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.dotInactive },
  tlLine: { flex: 1, width: 2, minHeight: 22 },
  tlText: { flex: 1, gap: 2, paddingTop: 4 },
});
