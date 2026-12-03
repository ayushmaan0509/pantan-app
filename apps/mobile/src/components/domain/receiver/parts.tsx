import type { TFunction } from 'i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import type { PartyRef, StatusKey } from '@/api';
import { Icon, type IconName } from '@/components/icons';
import { Skeleton, StatusChip, Txt } from '@/components/ui';
import { colors, radii } from '@/theme';
import { initials } from '@/utils/format';

import { isPerson } from './roles';

/*
 * Local variants of shared ui pieces whose HTML differs on these screens (BUILD_CONVENTIONS §2:
 * build a local variant rather than edit the shared one):
 * - CounterpartyCard: round avatar for electricians (PartyCard is always a rounded square).
 * - StateStrip: amber text #7A4E0B with a #B7791F icon, grey strip in ink (StatusStrip uses
 *   amberTextStrong / ink2).
 * - RequestRow: in-progress avatar is redTint/red with a plain border (PersonRow uses amber),
 *   and the meta line wraps as in the HTML.
 */

/** "Electrician · PAN-10245 · +91 98765 43210" / "Dealer · DL-2231 · Burrabazar". */
export function partyLine(t: TFunction<'receiver'>, party: PartyRef, extra?: string) {
  const role = t(`party.${party.role}`);
  return extra
    ? t('party.line', { role, id: party.publicId, extra })
    : t('party.lineShort', { role, id: party.publicId });
}

/** "Burrabazar, Kolkata" → "Burrabazar" (DistRequestDetail.html). */
export const shortLocation = (location?: string) => location?.split(',')[0]?.trim() || undefined;

// ------------------------------------------------------------------ CounterpartyCard

export function CounterpartyCard({ party, subtitle }: { party: PartyRef; subtitle: string }) {
  return (
    <View style={styles.party}>
      <View style={[styles.partyAvatar, { borderRadius: isPerson(party) ? 28 : 16 }]}>
        <Txt s={20} w={800} c={colors.red}>
          {initials(party.name)}
        </Txt>
      </View>
      <View style={styles.partyText}>
        <Txt s={18} w={800}>
          {party.name}
        </Txt>
        <Txt s={13} c={colors.ink2}>
          {subtitle}
        </Txt>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ StateStrip

const STRIP = {
  amber: { bg: colors.amberTint, fg: colors.amberText, icon: colors.amberStar },
  grey: { bg: colors.mute, fg: colors.ink, icon: colors.ink },
  green: { bg: colors.greenTint, fg: colors.greenText, icon: colors.greenText },
} as const;

/** "◷ Waiting for Nabil to confirm" (amber) / "↺ Arup cancelled · …" (grey) / "✓ Points received". */
export function StateStrip({ tone, icon, label }: { tone: keyof typeof STRIP; icon: IconName; label: string }) {
  const c = STRIP[tone];
  return (
    <View style={[styles.strip, { backgroundColor: c.bg }]} accessibilityRole="text">
      <Icon name={icon} size={20} color={c.icon} strokeWidth={2.4} />
      <Txt s={15} w={700} c={c.fg} style={styles.flex}>
        {label}
      </Txt>
    </View>
  );
}

// ------------------------------------------------------------------ RequestRow

export function RequestRow({
  name,
  meta,
  amount,
  status,
  highlight,
  onPress,
}: {
  name: string;
  meta: string;
  amount: string;
  status: StatusKey;
  highlight?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.rowAvatar, { backgroundColor: highlight ? colors.redTint : colors.mute }]}>
        <Txt s={16} w={800} c={highlight ? colors.red : colors.ink}>
          {initials(name)}
        </Txt>
      </View>
      <View style={styles.rowMiddle}>
        <Txt s={16} w={800} numberOfLines={1}>
          {name}
        </Txt>
        <Txt s={13} c={colors.ink2}>
          {meta}
        </Txt>
      </View>
      <View style={styles.rowRight}>
        <Txt s={17} w={800}>
          {amount}
        </Txt>
        <StatusChip status={status} withIcon />
      </View>
    </Pressable>
  );
}

/** "IN PROGRESS" / "TODAY" / "EARLIER": 14/800, tracking .06em, ink2; margin-top 4 first, 8 after. */
export function SectionLabel({ label, first }: { label: string; first?: boolean }) {
  return (
    <Txt s={14} w={800} ls={0.06} c={colors.ink2} style={{ marginTop: first ? 4 : 8 }} accessibilityRole="header">
      {label}
    </Txt>
  );
}

// ------------------------------------------------------------------ skeletons

/** RequestDetail / CancelNotice: party card, strip, amount card, rows, info. */
export function DetailSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <>
      <Skeleton height={90} radius={radii.card} />
      <Skeleton height={46} radius={radii.md} />
      <Skeleton height={124} radius={radii.cardBig} />
      <Skeleton height={rows * 53 + 8} radius={radii.card} />
      <Skeleton height={92} radius={radii.lg} />
    </>
  );
}

/** Reported / ClaimDone: hero circle, title, two subtitle lines, then a card. */
export function ResultSkeleton({ cardHeight = 250 }: { cardHeight?: number }) {
  return (
    <>
      <View style={styles.heroSkel}>
        <Skeleton width={104} height={104} radius={52} />
        <Skeleton width={230} height={30} radius={10} />
        <Skeleton width={290} height={18} radius={8} />
        <Skeleton width={200} height={18} radius={8} />
      </View>
      <Skeleton height={cardHeight} radius={radii.card} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
    backgroundColor: colors.redTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partyText: { flex: 1, gap: 3 },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radii.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radii.xl,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pressed: { opacity: 0.9 },
  rowAvatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  rowMiddle: { flex: 1, minWidth: 0, gap: 3 },
  rowRight: { alignItems: 'flex-end', gap: 6 },
  heroSkel: { alignItems: 'center', gap: 12, paddingTop: 12 },
});
