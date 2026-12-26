import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, LayoutAnimation, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { ApiError, type Gift, type GiftRequest, type StatusKey } from '@/api';
import { GiftBar, GiftProgressLine, GiftThumb } from '@/components/domain/rewards/Gifts';
import { Icon } from '@/components/icons';
import { TopBar } from '@/components/layout/Bars';
import { Screen } from '@/components/layout/Screen';
import { Card, ConfirmSheet, EmptyState, ErrorCard, InfoBox, SectionHeader, Skeleton, StatusChip, Txt } from '@/components/ui';
import { useFeature, useGifts, useIsGuest, useMyGiftRequests, useRedeemGift } from '@/hooks/api';
import { useReduceMotion } from '@/hooks/motion';
import { feedback } from '@/services/feedback';
import { toast } from '@/store/ui';
import { colors } from '@/theme';
import { dayMonthYear, groupIN } from '@/utils/format';
import { giftProgress, giftTimeline, hereIndex, type TimelineRow } from '@/utils/gifts';

const STATUS: Record<GiftRequest['status'], { chip: StatusKey; label: string; when: string }> = {
  PENDING: { chip: 'pending', label: 'gifts.statusPending', when: 'gifts.requestedOn' },
  DELIVERED: { chip: 'done', label: 'gifts.statusDelivered', when: 'gifts.deliveredOn' },
  REJECTED: { chip: 'rejected', label: 'gifts.statusRejected', when: 'gifts.rejectedOn' },
};

/** The timeline's red fill runs down from the top in this long, each time the screen opens. */
const FILL_MS = 1200;
const RAIL = 28;
const LINE = 3;
const THUMB = 64;
const THUMB_OPEN = 120;
const CARD_PAD = 12;
const NODE = 18;
const HERE_NODE = 22;
const START_NODE = 12;
/** Where each kind of row's node sits, from the row's top: level with what it marks. */
const NODE_TOP = {
  start: 3,
  here: 4,
  gift: CARD_PAD + THUMB / 2 - NODE / 2,
} as const;

/**
 * Milestone gifts (ADR-0022, ADR-0024 §2), electrician and dealer: Available / Redeemed / Total
 * earned, then a vertical milestone timeline — 0 pts at the top, a red line down to "You are
 * here", grey and dashed after it — with a card per gift that opens in place to its details.
 * Redeem asks first, then takes the points at once; Pantan delivers the gift (or rejects it and
 * the points come back). A guest sees it all with Redeem off.
 */
export function Gifts() {
  const { t } = useTranslation('redeem');
  const qc = useQueryClient();
  const guest = useIsGuest();
  const on = useFeature('gifts');
  const overview = useGifts();
  const requests = useMyGiftRequests();
  const [picked, setPicked] = useState<Gift | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const redeem = useRedeemGift({
    onSuccess: ({ request }) => {
      setPicked(null);
      feedback.success();
      toast(t('gifts.done', { name: request.name }));
    },
    onError: (e) => {
      setPicked(null);
      feedback.error();
      toast(e instanceof ApiError ? e.message : String(e));
    },
  });

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await qc.refetchQueries({ type: 'active' });
    } finally {
      setRefreshing(false);
    }
  };

  const data = overview.data;
  const canRedeem = on && !guest;

  return (
    <Screen
      header={<TopBar title={t('gifts.title')} />}
      contentStyle={styles.content}
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
    >
      {overview.isPending ? (
        <GiftsSkeleton />
      ) : overview.isError || !data ? (
        <ErrorCard error={overview.error} onRetry={() => void overview.refetch()} />
      ) : (
        <>
          <Figures available={data.available} redeemed={data.redeemed} earned={data.lifetimeEarned} />
          {guest ? (
            <InfoBox icon="lock" tone="amber">
              {t('gifts.guestNote')}
            </InfoBox>
          ) : !on ? (
            <InfoBox icon="info" tone="amber">
              {t('gifts.pausedNote')}
            </InfoBox>
          ) : null}

          <SectionHeader title={t('gifts.listTitle')} />
          {data.gifts.length === 0 ? (
            <EmptyState icon="gift" title={t('gifts.emptyTitle')} body={t('gifts.emptyBody')} />
          ) : (
            <Timeline gifts={data.gifts} available={data.available} enabled={canRedeem} onRedeem={setPicked} />
          )}
        </>
      )}

      <SectionHeader title={t('gifts.myRequests')} />
      {requests.isPending ? (
        <Skeleton height={76} radius={18} />
      ) : requests.isError ? (
        <ErrorCard error={requests.error} onRetry={() => void requests.refetch()} />
      ) : requests.data.length === 0 ? (
        <Txt s={14} c={colors.ink2} style={styles.none}>
          {t('gifts.noRequests')}
        </Txt>
      ) : (
        requests.data.map((r) => <RequestRow key={r.id} r={r} />)
      )}

      <ConfirmSheet
        visible={!!picked}
        onClose={() => !redeem.isPending && setPicked(null)}
        title={t('gifts.confirmTitle', { name: picked?.name ?? '' })}
        subtitle={t('gifts.confirmBody', {
          points: groupIN(picked?.points ?? 0),
          left: groupIN(Math.max(0, (data?.available ?? 0) - (picked?.points ?? 0))),
        })}
        confirmLabel={t('gifts.confirmYes', { points: groupIN(picked?.points ?? 0) })}
        cancelLabel={t('gifts.confirmNo')}
        loading={redeem.isPending}
        onConfirm={() => picked && redeem.mutate(picked.id)}
      />
    </Screen>
  );
}

function Figures({ available, redeemed, earned }: { available: number; redeemed: number; earned: number }) {
  const { t } = useTranslation('redeem');
  return (
    <Card style={styles.figures}>
      <View style={styles.figureRow}>
        <Figure label={t('gifts.available')} value={available} strong />
        <View style={styles.divider} />
        <Figure label={t('gifts.redeemed')} value={redeemed} />
        <View style={styles.divider} />
        <Figure label={t('gifts.totalEarned')} value={earned} />
      </View>
      <Txt s={13} lh={1.45} c={colors.ink2} align="center">
        {t('gifts.figuresNote')}
      </Txt>
    </Card>
  );
}

function Figure({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}: ${groupIN(Math.max(0, value))}`}>
      <Txt s={strong ? 24 : 20} w={800} c={strong ? colors.red : colors.ink} numberOfLines={1} adjustsFontSizeToFit>
        {groupIN(Math.max(0, value))}
      </Txt>
      <Txt s={13} w={600} c={colors.ink2} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

// ------------------------------------------------------------------ the timeline (ADR-0024 §2)

/**
 * The milestone timeline. Each row draws its own piece of the line (above and below its node), so
 * the line follows the cards as they open and close. On focus the red pieces fill one after
 * another from the top; with "reduce motion" on they're drawn at once.
 */
function Timeline({
  gifts,
  available,
  enabled,
  onRedeem,
}: {
  gifts: Gift[];
  available: number;
  enabled: boolean;
  onRedeem: (g: Gift) => void;
}) {
  const reduceMotion = useReduceMotion();
  const [openId, setOpenId] = useState<string | null>(null);
  const [fill] = useState(() => new Animated.Value(0));
  const rows = giftTimeline(gifts, available);
  const here = hereIndex(rows);
  // Red pieces, top to bottom: the start row's lower one, both of every gift row above "You are
  // here", and the one just above it: 2 × here in all.
  const redPieces = here * 2;

  useFocusEffect(
    useCallback(() => {
      fill.stopAnimation();
      if (reduceMotion) {
        fill.setValue(1);
        return undefined;
      }
      fill.setValue(0);
      const run = Animated.timing(fill, { toValue: 1, duration: FILL_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
      run.start();
      return () => run.stop();
    }, [fill, reduceMotion]),
  );

  const toggle = (id: string) => {
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
    setOpenId((cur) => (cur === id ? null : id));
  };

  /** The `k`th red piece's share of the fill, so the red runs down the line in order. */
  const piece = (k: number) =>
    fill.interpolate({
      inputRange: [k / Math.max(1, redPieces), (k + 1) / Math.max(1, redPieces)],
      outputRange: [0, 1],
      extrapolate: 'clamp',
    });

  return (
    <View>
      {rows.map((row, i) => {
        const last = i === rows.length - 1;
        // Pieces of the line above (top) and below (bottom) this row's node.
        const top: Piece = i === 0 ? 'none' : i <= here ? 'red' : 'grey';
        const bottom: Piece = last ? 'none' : i < here ? 'red' : 'grey';
        const topFill = top === 'red' ? piece(i * 2 - 1) : undefined;
        const bottomFill = bottom === 'red' ? piece(i * 2) : undefined;
        return (
          <View key={rowKey(row)} style={styles.tRow}>
            <Rail kind={row.kind} reached={row.kind !== 'gift' || row.reached} top={top} bottom={bottom} topFill={topFill} bottomFill={bottomFill} />
            <View style={styles.tBody}>
              {row.kind === 'start' ? (
                <StartLabel />
              ) : row.kind === 'here' ? (
                <HereLabel points={row.points} />
              ) : (
                <GiftCard
                  gift={row.gift}
                  available={available}
                  enabled={enabled}
                  open={openId === row.gift.id}
                  onToggle={() => toggle(row.gift.id)}
                  onRedeem={() => onRedeem(row.gift)}
                />
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

type Piece = 'red' | 'grey' | 'none';

const rowKey = (row: TimelineRow) => (row.kind === 'gift' ? row.gift.id : row.kind);

/** The left column of one row: the line above the node, the node, the line below it. */
function Rail({
  kind,
  reached,
  top,
  bottom,
  topFill,
  bottomFill,
}: {
  kind: TimelineRow['kind'];
  reached: boolean;
  top: Piece;
  bottom: Piece;
  topFill?: Animated.AnimatedInterpolation<number>;
  bottomFill?: Animated.AnimatedInterpolation<number>;
}) {
  const node = kind === 'start' ? START_NODE : kind === 'here' ? HERE_NODE : NODE;
  return (
    <View style={styles.rail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ height: NODE_TOP[kind] }}>
        <LinePiece piece={top} fill={topFill} />
      </View>
      {kind === 'here' ? (
        <HereNode />
      ) : (
        <View
          style={[
            styles.node,
            { width: node, height: node, borderRadius: node / 2 },
            reached ? styles.nodeReached : styles.nodeOpen,
          ]}
        >
          {reached && kind === 'gift' ? <View style={styles.nodeDot} /> : null}
        </View>
      )}
      <View style={styles.flex}>
        <LinePiece piece={bottom} fill={bottomFill} />
      </View>
    </View>
  );
}

/** One piece of the line: red (filling from the top as `fill` runs 0 → 1), grey dashes, or nothing. */
function LinePiece({ piece, fill }: { piece: Piece; fill?: Animated.AnimatedInterpolation<number> }) {
  if (piece === 'none') return null;
  if (piece === 'grey') {
    return (
      <View style={styles.piece}>
        <Svg width={LINE} height="100%">
          <Line x1={LINE / 2} y1={0} x2={LINE / 2} y2="100%" stroke={colors.dotInactive} strokeWidth={2} strokeDasharray="5 5" />
        </Svg>
      </View>
    );
  }
  return (
    <View style={[styles.piece, styles.pieceTrack]}>
      <Animated.View style={[styles.pieceRed, fill ? { transform: [{ scaleY: fill }] } : null]} />
    </View>
  );
}

/** "You are here": a red node with a soft pulse (still with "reduce motion" on). */
function HereNode() {
  const reduceMotion = useReduceMotion();
  const [pulse] = useState(() => new Animated.Value(0));
  useFocusEffect(
    useCallback(() => {
      pulse.setValue(0);
      if (reduceMotion) return undefined;
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.delay(400),
        ]),
      );
      loop.start();
      return () => loop.stop();
    }, [pulse, reduceMotion]),
  );
  const halo = {
    opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
    transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
  };
  return (
    <View style={styles.hereNode}>
      <Animated.View style={[styles.hereHalo, halo]} />
      <View style={styles.hereDot} />
    </View>
  );
}

function StartLabel() {
  const { t } = useTranslation('redeem');
  return (
    <Txt s={13} w={800} c={colors.ink2} style={styles.startLabel}>
      {t('gifts.timelineStart')}
    </Txt>
  );
}

function HereLabel({ points }: { points: number }) {
  const { t } = useTranslation('redeem');
  return (
    <View style={styles.hereRow}>
      <View style={styles.herePill}>
        <Icon name="mapPin" size={14} color={colors.white} strokeWidth={2.4} />
        <Txt s={13} w={800} c={colors.white} numberOfLines={1}>
          {t('gifts.youAreHere', { points: groupIN(points) })}
        </Txt>
      </View>
    </View>
  );
}

/**
 * One gift beside its node. Folded: the picture (64) on the left; the name, points and Redeem gift
 * or "N more points" on the right. Open: the picture grows to 120, then Details, the progress and
 * Redeem gift. A tap opens or folds it in place.
 */
function GiftCard({
  gift,
  available,
  enabled,
  open,
  onToggle,
  onRedeem,
}: {
  gift: Gift;
  available: number;
  enabled: boolean;
  open: boolean;
  onToggle: () => void;
  onRedeem: () => void;
}) {
  const { t } = useTranslation('redeem');
  const p = giftProgress(gift.points, available);
  const redeemable = enabled && p.ready;
  const status = p.ready ? t('gifts.ready') : t('gifts.more', { points: groupIN(p.short) });
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${t('gifts.a11yGift', { name: gift.name, points: groupIN(gift.points) })} ${status}`}
      accessibilityHint={open ? t('gifts.a11yFold') : t('gifts.a11yOpen')}
      style={({ pressed }) => [styles.gCard, p.ready && styles.gCardReady, open && styles.gCardOpen, pressed && styles.pressed]}
    >
      <View style={styles.gHead}>
        <GiftThumb gift={gift} size={open ? THUMB_OPEN : THUMB} />
        <View style={styles.gText}>
          <Txt s={15} w={800} numberOfLines={open ? 3 : 2}>
            {gift.name}
          </Txt>
          <Txt s={13} w={700} c={colors.red}>
            {t('gifts.points', { points: groupIN(gift.points) })}
          </Txt>
          {open ? null : p.ready ? (
            <RedeemButton small active={redeemable} name={gift.name} onPress={onRedeem} />
          ) : (
            <Txt s={13} w={600} c={colors.ink2}>
              {status}
            </Txt>
          )}
        </View>
        <View style={open ? styles.chevronUp : undefined}>
          <Icon name="chevronDown" size={18} color={colors.ink2} strokeWidth={2.4} />
        </View>
      </View>
      {open ? (
        <View style={styles.details}>
          <Txt s={12} w={800} ls={0.08} c={colors.ink2}>
            {t('gifts.details')}
          </Txt>
          <Txt s={14} lh={1.45} c={gift.description ? colors.ink : colors.ink2}>
            {gift.description ?? t('gifts.noDetails')}
          </Txt>
          <GiftBar value={p.fraction} />
          <GiftProgressLine points={gift.points} available={available} small />
          {p.ready ? <RedeemButton active={redeemable} name={gift.name} onPress={onRedeem} /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

function RedeemButton({ active, small, name, onPress }: { active: boolean; small?: boolean; name: string; onPress: () => void }) {
  const { t } = useTranslation('redeem');
  return (
    <Pressable
      onPress={onPress}
      disabled={!active}
      hitSlop={small ? 6 : 0}
      accessibilityRole="button"
      accessibilityLabel={`${t('gifts.redeemGift')}: ${name}`}
      accessibilityState={{ disabled: !active }}
      style={({ pressed }) => [small ? styles.redeemSmall : styles.redeemBig, !active && styles.redeemOff, pressed && styles.pressed]}
    >
      <Icon name="gift" size={small ? 14 : 18} color={active ? colors.white : colors.ink2} strokeWidth={2.2} />
      <Txt s={small ? 13 : 15} w={800} c={active ? colors.white : colors.ink2}>
        {t('gifts.redeemGift')}
      </Txt>
    </Pressable>
  );
}

function RequestRow({ r }: { r: GiftRequest }) {
  const { t } = useTranslation('redeem');
  const s = STATUS[r.status];
  const at = new Date(r.decidedAt ?? r.createdAt);
  return (
    <Card style={styles.request}>
      <GiftThumb gift={r} size={44} />
      <View style={styles.gText}>
        <Txt s={16} w={800} numberOfLines={1}>
          {r.name}
        </Txt>
        <Txt s={13} c={colors.ink2}>
          {t(s.when, { date: dayMonthYear(at) })}
        </Txt>
        {r.note ? (
          <Txt s={13} lh={1.4} c={r.status === 'REJECTED' ? colors.errorText : colors.ink2}>
            {r.note}
          </Txt>
        ) : null}
      </View>
      <View style={styles.requestRight}>
        <Txt s={15} w={800} c={r.status === 'REJECTED' ? colors.placeholder : colors.ink} style={r.status === 'REJECTED' ? styles.struck : undefined}>
          −{groupIN(r.points)}
        </Txt>
        <StatusChip status={s.chip} label={t(s.label)} />
      </View>
    </Card>
  );
}

function GiftsSkeleton() {
  return (
    <>
      <Skeleton height={112} radius={20} />
      <Skeleton width={90} height={18} radius={6} />
      <Skeleton height={92} radius={18} />
      <Skeleton height={92} radius={18} />
      <Skeleton height={92} radius={18} />
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: 14 },
  flex: { flex: 1 },
  figures: { gap: 12 },
  figureRow: { flexDirection: 'row', alignItems: 'center' },
  figure: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  divider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.line },
  // timeline
  tRow: { flexDirection: 'row', alignItems: 'stretch' },
  tBody: { flex: 1, minWidth: 0, paddingBottom: 12 },
  rail: { width: RAIL, alignItems: 'center', marginRight: 6 },
  piece: { flex: 1, width: LINE, alignSelf: 'center' },
  pieceTrack: { borderRadius: LINE / 2, backgroundColor: colors.mute, overflow: 'hidden' },
  pieceRed: { ...StyleSheet.absoluteFill, backgroundColor: colors.red, transformOrigin: 'top' },
  node: { alignItems: 'center', justifyContent: 'center' },
  nodeReached: { backgroundColor: colors.red, boxShadow: '0 1px 3px rgba(200,16,46,0.35)' },
  nodeOpen: { backgroundColor: colors.white, borderWidth: 2.5, borderColor: colors.dotInactive },
  nodeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.white },
  hereNode: { width: HERE_NODE, height: HERE_NODE, alignItems: 'center', justifyContent: 'center' },
  hereHalo: { ...StyleSheet.absoluteFill, borderRadius: HERE_NODE / 2, backgroundColor: colors.red },
  hereDot: {
    width: HERE_NODE,
    height: HERE_NODE,
    borderRadius: HERE_NODE / 2,
    backgroundColor: colors.red,
    borderWidth: 3,
    borderColor: colors.white,
    boxShadow: '0 2px 6px rgba(200,16,46,0.4)',
  },
  startLabel: { paddingTop: 1 },
  hereRow: { flexDirection: 'row' },
  herePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.red,
    boxShadow: '0 3px 8px rgba(200,16,46,0.25)',
    flexShrink: 1,
  },
  // gift cards
  gCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    padding: CARD_PAD,
    gap: 12,
  },
  gCardReady: { borderColor: colors.greenBorder },
  gCardOpen: { boxShadow: '0 6px 16px rgba(28,27,26,0.08)' },
  gHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  gText: { flex: 1, minWidth: 0, gap: 3 },
  chevronUp: { transform: [{ rotate: '180deg' }] },
  details: { gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
  redeemSmall: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.red,
  },
  redeemBig: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: colors.red,
  },
  redeemOff: { backgroundColor: colors.mute },
  pressed: { opacity: 0.85 },
  request: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  requestRight: { alignItems: 'flex-end', gap: 6 },
  struck: { textDecorationLine: 'line-through' },
  none: { paddingHorizontal: 2 },
});
