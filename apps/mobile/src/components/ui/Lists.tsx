import { type PropsWithChildren, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import type { LedgerItem, StatusKey } from '@/api';
import { Icon } from '@/components/icons';
import { colors, radii } from '@/theme';
import { dayMonth, signedPoints } from '@/utils/format';

import { StatusChip } from './Status';
import { Txt } from './Txt';

// ------------------------------------------------------------------ HistoryRow

/**
 * Ledger row (History, Recent Activity): 46 dp icon bubble (star on amber for earn, gift on
 * mute for redeem, card for claims), title 16/700, subtitle 14, date 13, points 18/800 right
 * (green "+", ink "−", struck grey when cancelled/rejected) and a status chip.
 */
export function HistoryRow({ item, onPress, showDate = true }: { item: LedgerItem; onPress?: () => void; showDate?: boolean }) {
  const earn = item.icon === 'earn';
  const ptsColor = item.struck ? colors.placeholder : item.points > 0 ? colors.green : colors.ink;
  const pts =
    item.struck || item.points === 0
      ? `${Math.abs(item.points)} Points`
      : `${signedPoints(item.points)} Points`;
  const content = (
    <>
      <View style={[styles.bubble, { backgroundColor: earn ? colors.amberTint : colors.mute }]}>
        <Icon
          name={earn ? 'star' : item.icon === 'claim' ? 'card' : 'gift'}
          size={24}
          color={earn ? colors.amberStar : colors.ink}
        />
      </View>
      <View style={styles.middle}>
        <Txt s={16} w={700} numberOfLines={1}>
          {item.title}
        </Txt>
        <Txt s={14} lh={1.35} c={colors.ink2} numberOfLines={2}>
          {item.subtitle}
        </Txt>
        {showDate ? (
          <Txt s={13} c={colors.ink2}>
            {dayMonth(new Date(item.createdAt))}
          </Txt>
        ) : null}
      </View>
      <View style={styles.right}>
        <Txt s={18} w={800} c={ptsColor} strike={item.struck} numberOfLines={1}>
          {pts}
        </Txt>
        <StatusChip status={item.status} />
      </View>
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/** "SEPTEMBER 2026"-style month header (14/800, tracking .06em, ink2). */
export function MonthHeader({ label }: { label: string }) {
  return (
    <Txt s={14} w={800} ls={0.06} c={colors.ink2} style={styles.month} accessibilityRole="header">
      {label}
    </Txt>
  );
}

// ------------------------------------------------------------------ PersonRow

/**
 * Incoming redemption row (DealerRequests, DistRequests): 46 dp circular initials avatar
 * (red tint while in progress), name 16/800, "PAN-10245 · 4:20 PM", amount 17/800 + chip.
 */
export function PersonRow({
  initials,
  name,
  meta,
  amount,
  status,
  statusLabel,
  highlight,
  onPress,
}: {
  initials: string;
  name: string;
  meta: string;
  amount: string;
  status: StatusKey;
  statusLabel?: string;
  highlight?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.row, highlight && styles.rowHighlight, pressed && styles.pressed]}
    >
      <View style={[styles.avatar, { backgroundColor: highlight ? colors.redTint : colors.mute }]}>
        <Txt s={16} w={800} c={highlight ? colors.red : colors.ink}>
          {initials}
        </Txt>
      </View>
      <View style={styles.middle}>
        <Txt s={16} w={800} numberOfLines={1}>
          {name}
        </Txt>
        <Txt s={13} c={colors.ink2} numberOfLines={1}>
          {meta}
        </Txt>
      </View>
      <View style={[styles.right, { gap: 6 }]}>
        <Txt s={17} w={800}>
          {amount}
        </Txt>
        <StatusChip status={status} label={statusLabel} withIcon />
      </View>
    </Pressable>
  );
}

// ------------------------------------------------------------------ Accordion

/** Help FAQs: one item open at a time (parent controls `open`), rotating chevron. */
export function AccordionItem({
  title,
  open,
  onToggle,
  children,
  last,
}: PropsWithChildren<{ title: string; open: boolean; onToggle: () => void; last?: boolean }>) {
  return (
    <View style={[styles.acc, !last && styles.accDivider]}>
      <Pressable
        onPress={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          onToggle();
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.accHead}
      >
        <Txt s={16} w={700} style={styles.middle}>
          {title}
        </Txt>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="chevronDown" size={22} color={colors.ink2} />
        </View>
      </Pressable>
      {open ? (
        <Txt s={15} lh={1.5} c={colors.ink2} style={styles.accBody}>
          {children}
        </Txt>
      ) : null}
    </View>
  );
}

/** Convenience wrapper keeping one item open at a time. */
export function Accordion({ items }: { items: { id: string; title: string; body: string }[] }) {
  const [open, setOpen] = useState<string | null>(items[0]?.id ?? null);
  return (
    <View style={styles.accCard}>
      {items.map((it, i) => (
        <AccordionItem
          key={it.id}
          title={it.title}
          open={open === it.id}
          onToggle={() => setOpen(open === it.id ? null : it.id)}
          last={i === items.length - 1}
        >
          {it.body}
        </AccordionItem>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ ProgressBar

/** Offer progress: amber → red gradient fill on a mute track. */
export function ProgressBar({ value, height = 8 }: { value: number; height?: number }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={[styles.track, { height, borderRadius: height / 2 }]}>
      <LinearGradient
        colors={[...colors.progress]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ width: `${pct * 100}%`, height, borderRadius: height / 2 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
  rowHighlight: { borderColor: colors.amberBorder },
  pressed: { opacity: 0.9 },
  bubble: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, minWidth: 0, gap: 3 },
  right: { alignItems: 'flex-end', gap: 8 },
  month: { marginTop: 12, marginBottom: 8 },
  accCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.card,
    paddingHorizontal: 18,
  },
  acc: {},
  accDivider: { borderBottomWidth: 1, borderBottomColor: colors.line },
  accHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12 },
  accBody: { paddingBottom: 16 },
  track: { backgroundColor: colors.mute, overflow: 'hidden', width: '100%' },
});
