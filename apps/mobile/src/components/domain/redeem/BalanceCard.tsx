import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Skeleton, Txt } from '@/components/ui';
import { colors } from '@/theme';
import { groupIN, inr } from '@/utils/format';

/**
 * Rewards / DealerRewards / DistRewards balance card (BS §9.3 #21): ₹ coin, "MY POINTS",
 * 56/800 balance, "Points · Worth ₹X", the role's action button and a note under it.
 */
export function BalanceCard({ points, action, note }: { points: number; action: ReactNode; note: string }) {
  const { t } = useTranslation('redeem');
  return (
    <View style={styles.card} accessibilityLabel={t('rewards.balanceA11y')}>
      <View style={styles.top}>
        <View style={styles.coin} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Txt s={28} w={800} c={colors.amberText}>
            ₹
          </Txt>
        </View>
        <Txt s={13} w={800} ls={0.1} c={colors.ink2}>
          {t('rewards.myPoints')}
        </Txt>
        <Txt s={56} w={800} lh={1} ls={-0.02} align="center" style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
          {groupIN(points)}
        </Txt>
        <WorthLine points={points} />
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
  return <Skeleton height={330} radius={24} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 24,
    paddingTop: 26,
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 20,
  },
  top: { alignItems: 'center', gap: 6 },
  coin: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#F7D271',
    borderWidth: 3,
    borderColor: colors.amberStar,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    boxShadow: 'inset 0 0 0 4px #FBE3A1, 0 4px 10px rgba(183,121,31,0.25)',
  },
  big: { alignSelf: 'stretch' },
  note: { marginTop: -8 },
});
