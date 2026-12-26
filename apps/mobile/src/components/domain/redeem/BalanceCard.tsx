import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Skeleton, Txt } from '@/components/ui';
import { useCountUp } from '@/hooks/motion';
import { colors } from '@/theme';
import { groupIN, inr } from '@/utils/format';

/**
 * Rewards / DealerRewards / DistRewards balance card (BS §9.3 #21, ADR-0024 §1): one row with
 * the ₹ coin, the balance counting up from 0 when the screen opens, "pts" and "= ₹X"; then the
 * role's action button and a note under it.
 */
export function BalanceCard({ points, action, note }: { points: number; action: ReactNode; note: string }) {
  const { t } = useTranslation('redeem');
  const shown = useCountUp(points);
  return (
    <View style={styles.card}>
      <View
        style={styles.row}
        accessible
        accessibilityLabel={t('rewards.balanceLine', { points: groupIN(points), amount: inr(points) })}
      >
        <View style={styles.coin} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Txt s={20} w={800} c={colors.amberText}>
            ₹
          </Txt>
        </View>
        <View style={styles.figure}>
          <Txt s={34} w={800} lh={1.1} ls={-0.02} numberOfLines={1} adjustsFontSizeToFit style={styles.number}>
            {groupIN(shown)}
          </Txt>
          <Txt s={14} w={700} c={colors.ink2} style={styles.pts}>
            {t('rewards.pts')}
          </Txt>
        </View>
        <View style={styles.worth}>
          <Txt s={15} w={800} c={colors.green} numberOfLines={1}>
            {t('rewards.worthEquals', { amount: inr(shown) })}
          </Txt>
        </View>
      </View>
      {action}
      <Txt s={14} c={colors.ink2} align="center" style={styles.note}>
        {note}
      </Txt>
    </View>
  );
}

/** "Points · Worth ₹520" (16/600 ink2, amount bold green). Also on ClaimSubmitted. */
export function WorthLine({ points }: { points: number }) {
  const { t } = useTranslation('redeem');
  return (
    <Txt s={16} w={600} c={colors.ink2} align="center">
      {t('common.worthPrefix')}
      <Txt s={16} w={700} c={colors.green}>
        {inr(points)}
      </Txt>
    </Txt>
  );
}

export function BalanceCardSkeleton() {
  return <Skeleton height={176} radius={24} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 24,
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 16,
    gap: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  coin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F7D271',
    borderWidth: 2.5,
    borderColor: colors.amberStar,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'inset 0 0 0 3px #FBE3A1, 0 3px 8px rgba(183,121,31,0.25)',
  },
  figure: { flexDirection: 'row', alignItems: 'baseline', gap: 5, flexShrink: 1, minWidth: 0 },
  number: { flexShrink: 1 },
  pts: { flexShrink: 0 },
  worth: {
    marginLeft: 'auto',
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.greenTint,
  },
  note: { marginTop: -6 },
});
