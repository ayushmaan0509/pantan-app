import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { go, roleRoute } from '@/app/navigation/nav';
import { Icon } from '@/components/icons';
import { ErrorCard, Skeleton, Txt } from '@/components/ui';
import { useWallet } from '@/hooks/api';
import { useRole } from '@/store/session';
import { colors, shadows } from '@/theme';
import { groupIN, inr } from '@/utils/format';

/**
 * MY POINTS card (BS §8): live balance from `useWallet`, role-specific value pill ("₹420 Value"
 * for electricians, "₹2,000" otherwise) and a green "+N points (added) today" strip from
 * `wallet.todayEarned`, hidden when 0, opening the role's History.
 */
export function PointsCard() {
  const { t } = useTranslation('home');
  const role = useRole() ?? 'ELECTRICIAN';
  const q = useWallet();
  if (q.isPending) return <PointsCardSkeleton />;
  if (q.isError || !q.data) return <ErrorCard error={q.error} onRetry={() => void q.refetch()} />;
  const w = q.data;
  const electrician = role === 'ELECTRICIAN';
  return (
    <View style={styles.card}>
      <View style={styles.body}>
        <View style={styles.header}>
          <View style={styles.headLeft}>
            <View style={styles.starBubble}>
              <Icon name="star" size={18} color={colors.amberStar} strokeWidth={2.2} />
            </View>
            <Txt s={13} w={800} ls={0.1} c={colors.ink2}>
              {t('points.myPoints')}
            </Txt>
          </View>
          <Pressable
            onPress={() => go(roleRoute('rewards'))}
            accessibilityRole="link"
            style={({ pressed }) => [styles.viewLink, pressed && styles.pressed]}
          >
            <Txt s={15} w={800} c={colors.red} numberOfLines={1}>
              {t('points.viewRewards')}
            </Txt>
            <Icon name="chevronRight" size={18} color={colors.red} strokeWidth={2.4} />
          </Pressable>
        </View>
        <View style={styles.balanceRow}>
          <View style={styles.balance}>
            <Txt s={40} w={800} lh={1} ls={-0.02} numberOfLines={1}>
              {groupIN(w.available)}
            </Txt>
            <Txt s={18} w={700} c={colors.ink2}>
              {t('points.points')}
            </Txt>
          </View>
          <View style={styles.valuePill}>
            <Txt s={16} w={800} c={colors.greenText} numberOfLines={1}>
              {electrician ? t('points.valueElectrician', { amount: inr(w.available) }) : inr(w.available)}
            </Txt>
          </View>
        </View>
      </View>
      {w.todayEarned > 0 ? (
        <Pressable
          onPress={() => go(roleRoute('history'))}
          accessibilityRole="link"
          style={({ pressed }) => [styles.footer, pressed && styles.pressed]}
        >
          <Icon name="check" size={18} color={colors.greenText} strokeWidth={2.6} />
          <Txt s={14} w={700} c={colors.greenText} style={styles.flex}>
            {t(electrician ? 'points.todayElectrician' : 'points.today', { points: groupIN(w.todayEarned) })}
          </Txt>
          <Icon name="chevronRight" size={16} color={colors.greenText} strokeWidth={2.4} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function PointsCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={styles.body}>
        <View style={[styles.header, styles.skelHeader]}>
          <Skeleton width={130} height={30} radius={10} />
          <Skeleton width={110} height={20} radius={8} />
        </View>
        <View style={styles.balanceRow}>
          <Skeleton width={150} height={40} radius={10} />
          <Skeleton width={110} height={36} radius={18} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.pointsBorder,
    borderRadius: 22,
    overflow: 'hidden',
    ...shadows.tile,
  },
  body: { paddingTop: 14, paddingRight: 12, paddingBottom: 16, paddingLeft: 18, gap: 6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  skelHeader: { minHeight: 44, paddingRight: 6 },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  starBubble: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.amberTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewLink: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, paddingHorizontal: 6 },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingRight: 6,
  },
  balance: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 },
  valuePill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: colors.greenTint,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 18,
    backgroundColor: colors.greenTint,
  },
  pressed: { opacity: 0.85 },
});
